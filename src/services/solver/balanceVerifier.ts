import type {
  AnonymizedStudent,
  ClassBalanceStats,
  FeasibilityCheckResult,
  GlobalSpreadMetrics,
  GradeAssignmentPlan,
  GradePolicy,
  HardViolation,
  PlanStrategyKey,
  TwinGroupMode,
} from '../../types/classBalance';

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function stdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  const variance = values.reduce((acc, v) => acc + (v - avg) * (v - avg), 0) / values.length;
  return Math.sqrt(variance);
}

function round(value: number, digits = 2): number {
  const p = Math.pow(10, digits);
  return Math.round(value * p) / p;
}

/**
 * 쌍둥이 그룹의 현재 유효 정책 반환 (기본값: SEPARATE)
 */
export function getEffectiveTwinMode(
  twinGroupId: string | undefined,
  policy: GradePolicy
): TwinGroupMode {
  if (!twinGroupId) return 'SEPARATE';
  return policy.hardConstraints.twinGroupOverrides?.[twinGroupId] ?? 'SEPARATE';
}

/**
 * 두 학생이 현재 정책상 반드시 분리되어야 하는 쌍인지 판별 (쌍둥이 합반 오버라이드 반영)
 */
export function isEffectiveSeparatePair(
  a: AnonymizedStudent,
  b: AnonymizedStudent,
  policy: GradePolicy
): boolean {
  if (!policy.hardConstraints.separatePairs) return false;
  if (!a.separateWith.includes(b.anonId) && !b.separateWith.includes(a.anonId)) {
    return false;
  }
  if (
    a.twinGroupId &&
    b.twinGroupId &&
    a.twinGroupId === b.twinGroupId &&
    getEffectiveTwinMode(a.twinGroupId, policy) === 'KEEP'
  ) {
    return false;
  }
  return true;
}

/**
 * 학년 전체 정원 및 특수교육대상자 배치 반 정원 감축 반영 유효 정원 계산
 */
export function computeEffectiveCapacities(
  classAssignments: Record<number, string[]>,
  studentMap: Map<string, AnonymizedStudent>,
  policy: GradePolicy,
  totalStudents: number
): {
  baseCapacity: number;
  byClass: Record<number, { base: number; reduction: number; effective: number; supportTier2Count: number }>;
} {
  const classCount = policy.targetClassCount;
  const reductionPer = policy.hardConstraints.reduceCapForSupport
    ? policy.hardConstraints.supportReductionPerStudent
    : 0;

  let totalSupportTier2 = 0;
  for (const s of studentMap.values()) {
    if (s.supportTier >= 2) totalSupportTier2 += 1;
  }

  const totalReduction = totalSupportTier2 * reductionPer;
  const baseCapacity = Math.ceil((totalStudents + totalReduction) / Math.max(1, classCount));

  const byClass: Record<number, { base: number; reduction: number; effective: number; supportTier2Count: number }> = {};

  for (let c = 1; c <= classCount; c++) {
    const ids = classAssignments[c] ?? [];
    let supportTier2Count = 0;
    for (const id of ids) {
      const s = studentMap.get(id);
      if (s && s.supportTier >= 2) supportTier2Count += 1;
    }
    const reduction = supportTier2Count * reductionPer;
    byClass[c] = {
      base: baseCapacity,
      reduction,
      effective: Math.max(1, baseCapacity - reduction),
      supportTier2Count,
    };
  }

  return { baseCapacity, byClass };
}

/**
 * 최적화 실행 전 수학적 불가능(Infeasible) 조건 사전 진단
 */
export function checkFeasibility(
  students: AnonymizedStudent[],
  policy: GradePolicy
): FeasibilityCheckResult {
  const reasons: string[] = [];
  const suggestions: string[] = [];
  const k = policy.targetClassCount;
  const studentMap = new Map(students.map((s) => [s.anonId, s]));

  if (k < 2) {
    reasons.push('목표 신설 학급 수는 최소 2개 반 이상이어야 합니다.');
  }
  if (students.length < k) {
    reasons.push(`총 학생 수(${students.length}명)가 목표 학급 수(${k}개 반)보다 적습니다.`);
    suggestions.push(`목표 학급 수를 ${Math.max(2, Math.floor(students.length / 2))}개 반 이하로 조정하세요.`);
  }

  // 고정 반 / 배제 반 충돌 검사
  const pinnedByClass = new Map<number, AnonymizedStudent[]>();
  for (const s of students) {
    if (s.pinnedClass !== undefined) {
      if (s.pinnedClass < 1 || s.pinnedClass > k) {
        reasons.push(`${s.anonId}의 고정 반(${s.pinnedClass}반)이 목표 학급 수(1~${k}반) 범위를 벗어납니다.`);
        suggestions.push(`고정 반 번호를 1~${k} 범위로 수정하세요.`);
      }
      if (s.excludedClasses?.includes(s.pinnedClass)) {
        reasons.push(`${s.anonId} 학생의 고정 반(${s.pinnedClass}반)이 배제 반 목록에도 포함되어 있습니다.`);
      }
      const list = pinnedByClass.get(s.pinnedClass) ?? [];
      list.push(s);
      pinnedByClass.set(s.pinnedClass, list);
    }

    if (s.excludedClasses && s.excludedClasses.length > 0) {
      const blockedValid = new Set(s.excludedClasses.filter((c) => c >= 1 && c <= k));
      if (blockedValid.size >= k) {
        reasons.push(`${s.anonId} 학생이 모든 신설 반(1~${k}반)에서 배제되었습니다.`);
        suggestions.push(`${s.anonId} 학생의 배제 반 중 최소 1개 반을 허용하세요.`);
      }
    }
  }

  // 동일 반에 고정된 분리/동명이인 쌍 충돌 검사
  for (const [c, list] of pinnedByClass.entries()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (
          policy.hardConstraints.separateHomonyms &&
          a.homonymGroupId &&
          a.homonymGroupId === b.homonymGroupId
        ) {
          reasons.push(`동명이인(${a.anonId}, ${b.anonId})이 모두 ${c}반으로 고정되어 분리 제약을 만족할 수 없습니다.`);
        }
        if (isEffectiveSeparatePair(a, b, policy)) {
          reasons.push(`분리 대상(${a.anonId}, ${b.anonId})이 모두 ${c}반으로 고정되어 분리 제약을 만족할 수 없습니다.`);
        }
      }
    }
  }

  // 동명이인 그룹 최대 크기 검사
  if (policy.hardConstraints.separateHomonyms) {
    const groupCounts = new Map<string, number>();
    for (const s of students) {
      if (s.homonymGroupId) {
        groupCounts.set(s.homonymGroupId, (groupCounts.get(s.homonymGroupId) ?? 0) + 1);
      }
    }
    for (const [gid, count] of groupCounts.entries()) {
      if (count > k) {
        reasons.push(`동명이인 그룹(${gid}) 인원(${count}명)이 목표 학급 수(${k}개 반)를 초과합니다.`);
        suggestions.push(`학급 수를 ${count}개 반 이상으로 늘리거나 동명이인 분리 Hard 제약을 완화하세요.`);
      }
    }
  }

  // 쌍둥이 그룹 최대 크기 검사 (SEPARATE 모드인 그룹만)
  if (policy.hardConstraints.separatePairs) {
    const twinCounts = new Map<string, number>();
    for (const s of students) {
      if (s.twinGroupId && getEffectiveTwinMode(s.twinGroupId, policy) === 'SEPARATE') {
        twinCounts.set(s.twinGroupId, (twinCounts.get(s.twinGroupId) ?? 0) + 1);
      }
    }
    for (const [tid, count] of twinCounts.entries()) {
      if (count > k) {
        reasons.push(`쌍둥이 그룹(${tid}) 인원(${count}명)이 목표 학급 수(${k}개 반)를 초과합니다.`);
        suggestions.push(`학급 수를 ${count}개 반 이상으로 조정하거나 합반(KEEP)으로 전환하세요.`);
      }
    }
  }

  // 쌍둥이 합반(KEEP) 모드인데 멤버들이 서로 다른 반에 고정된 경우
  const twinMembers = new Map<string, AnonymizedStudent[]>();
  for (const s of students) {
    if (s.twinGroupId && getEffectiveTwinMode(s.twinGroupId, policy) === 'KEEP') {
      const list = twinMembers.get(s.twinGroupId) ?? [];
      list.push(s);
      twinMembers.set(s.twinGroupId, list);
    }
  }
  for (const [tid, list] of twinMembers.entries()) {
    const pins = new Set(list.map((m) => m.pinnedClass).filter((p): p is number => p !== undefined));
    if (pins.size > 1) {
      reasons.push(`합반 지정된 쌍둥이 그룹(${tid}) 멤버가 서로 다른 반(${Array.from(pins).join(', ')}반)에 고정되었습니다.`);
    }
  }

  // 특수교육대상자 반당 최대 인원 검사
  const support2Count = students.filter((s) => s.supportTier >= 2).length;
  if (
    policy.hardConstraints.maxSupportTier2PerClass !== null &&
    policy.hardConstraints.maxSupportTier2PerClass * k < support2Count
  ) {
    reasons.push(
      `지원 대상(supportTier≥2) ${support2Count}명을 반당 최대 ${policy.hardConstraints.maxSupportTier2PerClass}명 제한으로 ${k}개 반에 모두 배치할 수 없습니다.`
    );
    suggestions.push(`반당 최대 인원을 ${Math.ceil(support2Count / k)}명 이상으로 상향하세요.`);
  }

  // 집중 생활지도 반당 최대 인원 검사
  const highBehavCount = students.filter((s) => s.behaviorWeight >= 3).length;
  if (
    policy.hardConstraints.maxHighBehaviorPerClass !== null &&
    policy.hardConstraints.maxHighBehaviorPerClass * k < highBehavCount
  ) {
    reasons.push(
      `집중 생활지도(가중치 3) ${highBehavCount}명을 반당 최대 ${policy.hardConstraints.maxHighBehaviorPerClass}명 제한으로 ${k}개 반에 모두 배치할 수 없습니다.`
    );
    suggestions.push(`반당 최대 인원을 ${Math.ceil(highBehavCount / k)}명 이상으로 상향하세요.`);
  }

  // 고정 반 정원 초과 체크
  const { baseCapacity } = computeEffectiveCapacities({}, studentMap, policy, students.length);
  const redPer = policy.hardConstraints.reduceCapForSupport
    ? policy.hardConstraints.supportReductionPerStudent
    : 0;
  for (const [c, list] of pinnedByClass.entries()) {
    const sup2 = list.filter((s) => s.supportTier >= 2).length;
    const effCap = Math.max(1, baseCapacity - sup2 * redPer);
    if (list.length > effCap) {
      reasons.push(`${c}반에 고정된 학생(${list.length}명)이 유효 정원(${effCap}명)을 초과합니다.`);
    }
  }

  return {
    feasible: reasons.length === 0,
    reasons,
    suggestions,
  };
}

/**
 * 결정론적 100% 반 편성 검증기
 */
export function verifyClassAssignment(
  classAssignments: Record<number, string[]>,
  students: AnonymizedStudent[],
  policy: GradePolicy
): {
  hardViolations: HardViolation[];
  classStats: ClassBalanceStats[];
  metrics: GlobalSpreadMetrics;
} {
  const k = policy.targetClassCount;
  const studentMap = new Map<string, AnonymizedStudent>();
  for (const s of students) studentMap.set(s.anonId, s);

  const normalizedAssignments: Record<number, string[]> = {};
  for (let c = 1; c <= k; c++) {
    normalizedAssignments[c] = [...(classAssignments[c] ?? [])];
  }

  const hardViolations: HardViolation[] = [];
  const classViolationCounts = new Map<number, number>();
  const addViolation = (v: HardViolation) => {
    hardViolations.push(v);
    classViolationCounts.set(v.classNo, (classViolationCounts.get(v.classNo) ?? 0) + 1);
  };

  const seenCount = new Map<string, number[]>();
  for (let c = 1; c <= k; c++) {
    for (const id of normalizedAssignments[c]) {
      const list = seenCount.get(id) ?? [];
      list.push(c);
      seenCount.set(id, list);
    }
  }

  // 1) 미배정 / 중복 배정 검출
  for (const s of students) {
    const classes = seenCount.get(s.anonId) ?? [];
    if (classes.length === 0) {
      addViolation({
        id: `UNASSIGNED_${s.anonId}`,
        type: 'UNASSIGNED_STUDENT',
        classNo: 0,
        anonIds: [s.anonId],
        message: `${s.anonId} 학생이 어떤 반에도 배정되지 않았습니다.`,
        severity: 'HARD',
      });
    } else if (classes.length > 1) {
      addViolation({
        id: `DUP_${s.anonId}`,
        type: 'DUPLICATE_STUDENT',
        classNo: classes[0],
        anonIds: [s.anonId],
        message: `${s.anonId} 학생이 여러 반(${classes.map((c) => `${c}반`).join(', ')})에 중복 배정되었습니다.`,
        severity: 'HARD',
      });
    }
  }

  // 2) 유효 정원 계산
  const capacities = computeEffectiveCapacities(
    normalizedAssignments,
    studentMap,
    policy,
    students.length
  );

  // 전체 희망짝 쌍 수 계산
  const allKeepPairSet = new Set<string>();
  for (const s of students) {
    for (const other of s.keepWith) {
      if (studentMap.has(other)) {
        const key = s.anonId < other ? `${s.anonId}|${other}` : `${other}|${s.anonId}`;
        allKeepPairSet.add(key);
      }
    }
  }

  // 3) 쌍둥이 합반(KEEP) 위반 검사
  const twinGroupsMap = new Map<string, AnonymizedStudent[]>();
  for (const s of students) {
    if (s.twinGroupId && getEffectiveTwinMode(s.twinGroupId, policy) === 'KEEP') {
      const list = twinGroupsMap.get(s.twinGroupId) ?? [];
      list.push(s);
      twinGroupsMap.set(s.twinGroupId, list);
    }
  }
  for (const [tid, members] of twinGroupsMap.entries()) {
    const placedClasses = new Set(
      members.map((m) => (seenCount.get(m.anonId) ?? [])[0]).filter((c) => c !== undefined)
    );
    if (placedClasses.size > 1) {
      const firstClass = Array.from(placedClasses)[0] ?? 0;
      addViolation({
        id: `TWIN_KEEP_${tid}`,
        type: 'TWIN_KEEP_BROKEN',
        classNo: firstClass,
        anonIds: members.map((m) => m.anonId),
        message: `합반 지정된 쌍둥이(${tid}: ${members.map((m) => m.anonId).join(', ')})가 다른 반에 배치되었습니다.`,
        severity: 'HARD',
      });
    }
  }

  // 4) 반별 제약 검사 & 통계 계산
  const classStats: ClassBalanceStats[] = [];
  let totalIsolatedStudents = 0;
  let totalKeptPairs = 0;
  let prevPrevOverlapCount = 0;
  const prevClasses = Array.from(new Set(students.map((s) => s.prevClass))).sort((a, b) => a - b);

  for (let c = 1; c <= k; c++) {
    const ids = normalizedAssignments[c];
    const members = ids
      .map((id) => studentMap.get(id))
      .filter((s): s is AnonymizedStudent => s !== undefined);
    const memberSet = new Set(members.map((m) => m.anonId));
    const capInfo = capacities.byClass[c];

    // 정원 초과 검사
    if (members.length > capInfo.effective) {
      const msg =
        capInfo.reduction > 0
          ? `${c}반 정원 초과: 현재 ${members.length}명 / 유효 정원 ${capInfo.effective}명 (지원대상 정원감축 -${capInfo.reduction}명 반영)`
          : `${c}반 정원 초과: 현재 ${members.length}명 / 기준 정원 ${capInfo.effective}명`;
      addViolation({
        id: `CAP_${c}`,
        type: 'CAPACITY_EXCEEDED',
        classNo: c,
        anonIds: members.map((m) => m.anonId),
        message: msg,
        severity: 'HARD',
      });
    }

    // 고정 반 / 배제 반 검사
    for (const m of members) {
      if (m.pinnedClass !== undefined && m.pinnedClass !== c) {
        addViolation({
          id: `PIN_${m.anonId}`,
          type: 'PINNED_CLASS_MISMATCH',
          classNo: c,
          anonIds: [m.anonId],
          message: `${m.anonId} 학생은 ${m.pinnedClass}반 고정 대상이나 현재 ${c}반에 배치되어 있습니다.`,
          severity: 'HARD',
        });
      }
      if (m.excludedClasses && m.excludedClasses.includes(c)) {
        addViolation({
          id: `EXC_${m.anonId}_${c}`,
          type: 'EXCLUDED_CLASS_ASSIGNED',
          classNo: c,
          anonIds: [m.anonId],
          message: `${m.anonId} 학생은 ${c}반 배제 대상이나 현재 ${c}반에 배치되어 있습니다.`,
          severity: 'HARD',
        });
      }
    }

    // 동명이인 동일 반 검사
    if (policy.hardConstraints.separateHomonyms) {
      const hMap = new Map<string, string[]>();
      for (const m of members) {
        if (m.homonymGroupId) {
          const list = hMap.get(m.homonymGroupId) ?? [];
          list.push(m.anonId);
          hMap.set(m.homonymGroupId, list);
        }
      }
      for (const [gid, hIds] of hMap.entries()) {
        if (hIds.length > 1) {
          addViolation({
            id: `HOMONYM_${c}_${gid}`,
            type: 'HOMONYM_SAME_CLASS',
            classNo: c,
            anonIds: hIds,
            message: `${c}반에 동명이인 그룹(${gid}: ${hIds.join(', ')})이 함께 배치되었습니다.`,
            severity: 'HARD',
          });
        }
      }
    }

    // 쌍둥이·갈등 분리 페어 동일 반 검사
    if (policy.hardConstraints.separatePairs) {
      const reportedPairs = new Set<string>();
      for (const m of members) {
        for (const otherId of m.separateWith) {
          if (memberSet.has(otherId)) {
            const otherStudent = studentMap.get(otherId);
            if (!otherStudent || !isEffectiveSeparatePair(m, otherStudent, policy)) continue;
            const pairKey = m.anonId < otherId ? `${m.anonId}|${otherId}` : `${otherId}|${m.anonId}`;
            if (!reportedPairs.has(pairKey)) {
              reportedPairs.add(pairKey);
              const isTwin = m.twinGroupId && otherStudent.twinGroupId === m.twinGroupId;
              addViolation({
                id: `SEP_${c}_${pairKey}`,
                type: 'SEPARATE_PAIR_SAME_CLASS',
                classNo: c,
                anonIds: [m.anonId, otherId],
                message: isTwin
                  ? `${c}반에 쌍둥이(${m.anonId}, ${otherId})가 함께 배치되었습니다.`
                  : `${c}반에 분리 대상 학생(${m.anonId}, ${otherId})이 함께 배치되었습니다.`,
                severity: 'HARD',
              });
            }
          }
        }
      }
    }

    // 반당 지원대상 최대 인원 검사
    if (
      policy.hardConstraints.maxSupportTier2PerClass !== null &&
      capInfo.supportTier2Count > policy.hardConstraints.maxSupportTier2PerClass
    ) {
      addViolation({
        id: `MAX_SUP_${c}`,
        type: 'MAX_PER_CLASS_EXCEEDED',
        classNo: c,
        anonIds: members.filter((m) => m.supportTier >= 2).map((m) => m.anonId),
        message: `${c}반 특수교육지원 대상(${capInfo.supportTier2Count}명)이 반당 최대(${policy.hardConstraints.maxSupportTier2PerClass}명)를 초과했습니다.`,
        severity: 'HARD',
      });
    }

    // 반당 집중 생활지도 최대 인원 검사
    const highBehaviorMembers = members.filter((m) => m.behaviorWeight >= 3);
    if (
      policy.hardConstraints.maxHighBehaviorPerClass !== null &&
      highBehaviorMembers.length > policy.hardConstraints.maxHighBehaviorPerClass
    ) {
      addViolation({
        id: `MAX_BEH_${c}`,
        type: 'MAX_PER_CLASS_EXCEEDED',
        classNo: c,
        anonIds: highBehaviorMembers.map((m) => m.anonId),
        message: `${c}반 집중 생활지도 대상(${highBehaviorMembers.length}명)이 반당 최대(${policy.hardConstraints.maxHighBehaviorPerClass}명)를 초과했습니다.`,
        severity: 'HARD',
      });
    }

    // 반별 통계 집계
    const maleCount = members.filter((m) => m.gender === 'M').length;
    const femaleCount = members.length - maleCount;
    const academicScores = members.map((m) => m.academicScore);
    const academicTierCounts: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const m of members) {
      academicTierCounts[m.academicTier] += 1;
    }

    const behaviorSum = members.reduce((acc, m) => acc + m.behaviorWeight, 0);
    const supportCount = members.filter((m) => m.supportTier >= 1).length;
    const leaderCount = members.filter((m) => m.leadFlag).length;
    const transferOutCount = members.filter((m) => m.transferOut).length;

    const prevClassCounts: Record<number, number> = {};
    for (const pc of prevClasses) prevClassCounts[pc] = 0;
    for (const m of members) {
      prevClassCounts[m.prevClass] = (prevClassCounts[m.prevClass] ?? 0) + 1;
    }
    const prevSpreadValues = prevClasses.map((pc) => prevClassCounts[pc] ?? 0);

    const minFriends = policy.hardConstraints.minPrevClassmates;
    let isolatedStudentCount = 0;
    if (minFriends > 0) {
      for (const m of members) {
        const samePrevTotal = prevClassCounts[m.prevClass] ?? 0;
        if (samePrevTotal - 1 < minFriends) {
          isolatedStudentCount += 1;
        }
      }
    }
    totalIsolatedStudents += isolatedStudentCount;

    const keptSet = new Set<string>();
    for (const m of members) {
      for (const otherId of m.keepWith) {
        if (memberSet.has(otherId)) {
          const key = m.anonId < otherId ? `${m.anonId}|${otherId}` : `${otherId}|${m.anonId}`;
          keptSet.add(key);
        }
      }
    }
    totalKeptPairs += keptSet.size;

    // 전전반(2년 연속) 동일 반 중복 쌍 수 집계
    const ppCounts = new Map<number, number>();
    for (const m of members) {
      if (m.prevPrevClass !== undefined && m.prevPrevClass >= 1) {
        ppCounts.set(m.prevPrevClass, (ppCounts.get(m.prevPrevClass) ?? 0) + 1);
      }
    }
    for (const cnt of ppCounts.values()) {
      if (cnt >= 2) prevPrevOverlapCount += (cnt * (cnt - 1)) / 2;
    }

    classStats.push({
      classNo: c,
      totalCount: members.length,
      baseCapacity: capInfo.base,
      effectiveCapacity: capInfo.effective,
      reductionApplied: capInfo.reduction,
      maleCount,
      femaleCount,
      genderRatioMalePct: members.length > 0 ? round((maleCount / members.length) * 100, 1) : 0,
      academicMean: round(mean(academicScores), 2),
      academicStd: round(stdDev(academicScores), 2),
      academicTierCounts,
      behaviorSum,
      highBehaviorCount: highBehaviorMembers.length,
      supportCount,
      supportTier2Count: capInfo.supportTier2Count,
      leaderCount,
      transferOutCount,
      prevClassCounts,
      prevClassSpreadStd: round(stdDev(prevSpreadValues), 2),
      isolatedStudentCount,
      keptPairCount: keptSet.size,
      violationCount: classViolationCounts.get(c) ?? 0,
    });
  }

  // 5) 전역 편차 지표 & 0~100 균형 지수 산출
  const maleRatios = classStats.map((s) => s.genderRatioMalePct);
  const academicMeans = classStats.map((s) => s.academicMean);
  const behaviorSums = classStats.map((s) => s.behaviorSum);
  const leaderCounts = classStats.map((s) => s.leaderCount);
  const capDeltas = classStats.map((s) => s.effectiveCapacity - s.totalCount);

  const academicMeanRange = round(Math.max(...academicMeans) - Math.min(...academicMeans), 2);
  const academicMeanStd = round(stdDev(academicMeans), 2);

  // 학력 5단계 등급별 반 간 최대-최소 폭 합계
  let academicTierSpread = 0;
  for (const tier of [1, 2, 3, 4, 5] as const) {
    const vals = classStats.map((s) => s.academicTierCounts[tier]);
    academicTierSpread += Math.max(...vals) - Math.min(...vals);
  }

  const behaviorSumRange = Math.max(...behaviorSums) - Math.min(...behaviorSums);
  const behaviorSumStd = round(stdDev(behaviorSums), 2);
  const leaderCountRange = Math.max(...leaderCounts) - Math.min(...leaderCounts);
  const maleRatioStdPct = round(stdDev(maleRatios), 2);
  const capacityRange = Math.max(...capDeltas) - Math.min(...capDeltas);

  let prevClassMaxConcentration = 0;
  for (const s of classStats) {
    for (const count of Object.values(s.prevClassCounts)) {
      if (count > prevClassMaxConcentration) prevClassMaxConcentration = count;
    }
  }

  const w = policy.softWeights;
  const wTotal = Math.max(1, w.gender + w.academic + w.behavior + w.leader + w.prevClass + w.friendKeep);

  const genderPenalty = Math.min(25, maleRatioStdPct * 1.6) * (w.gender / wTotal) * 2.6;
  const acadPenalty = Math.min(25, academicMeanStd * 4.8) * (w.academic / wTotal) * 2.4;
  const tierPenalty =
    policy.hardConstraints.balanceAcademicTiers !== false
      ? Math.min(10, Math.max(0, academicTierSpread - 5) * 0.7) * (w.academic / wTotal) * 2.0
      : 0;
  const behavPenalty = Math.min(25, behaviorSumStd * 2.2) * (w.behavior / wTotal) * 2.6;
  const leadPenalty = Math.min(20, leaderCountRange * 3.5) * (w.leader / wTotal) * 2.4;

  const avgPrevPerClass = students.length / Math.max(1, k * Math.max(1, prevClasses.length));
  const prevExcess = Math.max(0, prevClassMaxConcentration - Math.ceil(avgPrevPerClass) - 1);
  const prevPenalty = Math.min(18, prevExcess * 3.2) * (w.prevClass / wTotal) * 2.2;

  const keptTotal = allKeepPairSet.size;
  const friendMissRatio = keptTotal > 0 ? (keptTotal - totalKeptPairs) / keptTotal : 0;
  const isolatedRatio = students.length > 0 ? totalIsolatedStudents / students.length : 0;
  const friendPenalty =
    Math.min(18, friendMissRatio * 14 + isolatedRatio * 20) * (w.friendKeep / wTotal) * 2.0;

  const violationPenalty = hardViolations.length * 18;
  const rawScore =
    100 -
    (genderPenalty +
      acadPenalty +
      tierPenalty +
      behavPenalty +
      leadPenalty +
      prevPenalty +
      friendPenalty +
      violationPenalty);
  const globalBalanceScore = round(Math.max(0, Math.min(100, rawScore)), 1);

  return {
    hardViolations,
    classStats,
    metrics: {
      totalStudents: students.length,
      totalViolations: hardViolations.length,
      capacityRange,
      maleRatioStdPct,
      academicMeanRange,
      academicMeanStd,
      academicTierSpread,
      behaviorSumRange,
      behaviorSumStd,
      leaderCountRange,
      prevClassMaxConcentration,
      totalIsolatedStudents,
      keptPairSuccessCount: totalKeptPairs,
      keptPairTotalCount: keptTotal,
      prevPrevOverlapCount,
      globalBalanceScore,
    },
  };
}

export function buildVerifiedPlan(params: {
  planId: string;
  strategyKey: PlanStrategyKey;
  strategyLabel: string;
  strategyDescription: string;
  source: 'LOCAL' | 'GEMINI' | 'GEMINI_HYBRID';
  classAssignments: Record<number, string[]>;
  students: AnonymizedStudent[];
  policy: GradePolicy;
  note?: string;
}): GradeAssignmentPlan {
  const verified = verifyClassAssignment(params.classAssignments, params.students, params.policy);
  return {
    planId: params.planId,
    strategyKey: params.strategyKey,
    strategyLabel: params.strategyLabel,
    strategyDescription: params.strategyDescription,
    source: params.source,
    classAssignments: params.classAssignments,
    hardViolations: verified.hardViolations,
    classStats: verified.classStats,
    metrics: verified.metrics,
    createdAt: new Date().toISOString(),
    note: params.note,
  };
}

export function buildViolatingStudentMap(violations: HardViolation[]): Map<string, HardViolation[]> {
  const map = new Map<string, HardViolation[]>();
  for (const v of violations) {
    if (v.type === 'CAPACITY_EXCEEDED') continue;
    for (const id of v.anonIds) {
      const list = map.get(id) ?? [];
      list.push(v);
      map.set(id, list);
    }
  }
  return map;
}
