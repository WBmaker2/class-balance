import type {
  AnonymizedStudent,
  ClassBalanceStats,
  FeasibilityCheckResult,
  GlobalSpreadMetrics,
  GradeAssignmentPlan,
  GradePolicy,
  HardViolation,
  PlanStrategyKey,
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
 * 학년 전체 정원 및 특수교육대상자 배치 반 정원 감축 반영 유효 정원 계산
 * 예: 210명, 7개 반, 특수교육 3명(감축 2명/인)
 *  - 일반 반 기준 정원: ceil((210 + 3*2) / 7) = 31명
 *  - 특수교육 배치 반(1명): 31 - 2 = 29명
 *  - 총 좌석: 4*31 + 3*29 = 211 >= 210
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

  if (k < 2) {
    reasons.push('목표 신설 학급 수는 최소 2개 반 이상이어야 합니다.');
  }
  if (students.length < k) {
    reasons.push(`총 학생 수(${students.length}명)가 목표 학급 수(${k}개 반)보다 적습니다.`);
    suggestions.push(`목표 학급 수를 ${Math.max(2, Math.floor(students.length / 2))}개 반 이하로 조정하세요.`);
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

  // 쌍둥이 그룹 최대 크기 검사
  if (policy.hardConstraints.separatePairs) {
    const twinCounts = new Map<string, number>();
    for (const s of students) {
      if (s.twinGroupId) {
        twinCounts.set(s.twinGroupId, (twinCounts.get(s.twinGroupId) ?? 0) + 1);
      }
    }
    for (const [tid, count] of twinCounts.entries()) {
      if (count > k) {
        reasons.push(`쌍둥이 그룹(${tid}) 인원(${count}명)이 목표 학급 수(${k}개 반)를 초과합니다.`);
        suggestions.push(`학급 수를 ${count}개 반 이상으로 조정하세요.`);
      }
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
    suggestions.push(
      `반당 최대 인원을 ${Math.ceil(support2Count / k)}명 이상으로 상향하세요.`
    );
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
    suggestions.push(
      `반당 최대 인원을 ${Math.ceil(highBehavCount / k)}명 이상으로 상향하세요.`
    );
  }

  return {
    feasible: reasons.length === 0,
    reasons,
    suggestions,
  };
}

/**
 * 결정론적 100% 반 편성 검증기
 * - Hard 제약 위반을 빠짐없이 검출
 * - 반별 통계 및 학년 전역 분산·균형 지수(0~100) 산출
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
      hardViolations.push({
        id: `UNASSIGNED_${s.anonId}`,
        type: 'UNASSIGNED_STUDENT',
        classNo: 0,
        anonIds: [s.anonId],
        message: `${s.anonId} 학생이 어떤 반에도 배정되지 않았습니다.`,
        severity: 'HARD',
      });
    } else if (classes.length > 1) {
      hardViolations.push({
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

  // 3) 반별 제약 검사 & 통계 계산
  const classViolationCounts = new Map<number, number>();
  const addViolation = (v: HardViolation) => {
    hardViolations.push(v);
    classViolationCounts.set(v.classNo, (classViolationCounts.get(v.classNo) ?? 0) + 1);
  };

  const classStats: ClassBalanceStats[] = [];
  let totalIsolatedStudents = 0;
  let totalKeptPairs = 0;

  // 이전 반 목록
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
            const pairKey = m.anonId < otherId ? `${m.anonId}|${otherId}` : `${otherId}|${m.anonId}`;
            if (!reportedPairs.has(pairKey)) {
              reportedPairs.add(pairKey);
              const otherStudent = studentMap.get(otherId);
              const isTwin = m.twinGroupId && otherStudent?.twinGroupId === m.twinGroupId;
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
    const behaviorSum = members.reduce((acc, m) => acc + m.behaviorWeight, 0);
    const supportCount = members.filter((m) => m.supportTier >= 1).length;
    const leaderCount = members.filter((m) => m.leadFlag).length;

    const prevClassCounts: Record<number, number> = {};
    for (const pc of prevClasses) prevClassCounts[pc] = 0;
    for (const m of members) {
      prevClassCounts[m.prevClass] = (prevClassCounts[m.prevClass] ?? 0) + 1;
    }
    const prevSpreadValues = prevClasses.map((pc) => prevClassCounts[pc] ?? 0);

    // 고립 학생 수 (이전 반 친구가 본인 포함 minPrevClassmates+1 미만인 경우)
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

    // 희망짝 유지 성공 쌍 수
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
      behaviorSum,
      highBehaviorCount: highBehaviorMembers.length,
      supportCount,
      supportTier2Count: capInfo.supportTier2Count,
      leaderCount,
      prevClassCounts,
      prevClassSpreadStd: round(stdDev(prevSpreadValues), 2),
      isolatedStudentCount,
      keptPairCount: keptSet.size,
      violationCount: classViolationCounts.get(c) ?? 0,
    });
  }

  // 4) 전역 편차 지표 & 0~100 균형 지수 산출
  const maleRatios = classStats.map((s) => s.genderRatioMalePct);
  const academicMeans = classStats.map((s) => s.academicMean);
  const behaviorSums = classStats.map((s) => s.behaviorSum);
  const leaderCounts = classStats.map((s) => s.leaderCount);
  const capDeltas = classStats.map((s) => s.effectiveCapacity - s.totalCount);

  const academicMeanRange = round(Math.max(...academicMeans) - Math.min(...academicMeans), 2);
  const academicMeanStd = round(stdDev(academicMeans), 2);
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

  // 균형 지수 계산 (100점 만점)
  const w = policy.softWeights;
  const wTotal = Math.max(1, w.gender + w.academic + w.behavior + w.leader + w.prevClass + w.friendKeep);

  const genderPenalty = Math.min(25, maleRatioStdPct * 1.6) * (w.gender / wTotal) * 2.6;
  const acadPenalty = Math.min(25, academicMeanStd * 4.8) * (w.academic / wTotal) * 2.6;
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
  const rawScore = 100 - (genderPenalty + acadPenalty + behavPenalty + leadPenalty + prevPenalty + friendPenalty + violationPenalty);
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
      behaviorSumRange,
      behaviorSumStd,
      leaderCountRange,
      prevClassMaxConcentration,
      totalIsolatedStudents,
      keptPairSuccessCount: totalKeptPairs,
      keptPairTotalCount: keptTotal,
      globalBalanceScore,
    },
  };
}

/**
 * 배정 맵과 메타 정보로 완전한 GradeAssignmentPlan 객체 생성
 */
export function buildVerifiedPlan(params: {
  planId: string;
  strategyKey: PlanStrategyKey;
  strategyLabel: string;
  strategyDescription: string;
  source: 'LOCAL' | 'GEMINI';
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

/**
 * 특정 학생이 현재 위반에 연루되어 있는지 빠른 조회용 맵 생성
 */
export function buildViolatingStudentMap(violations: HardViolation[]): Map<string, HardViolation[]> {
  const map = new Map<string, HardViolation[]>();
  for (const v of violations) {
    if (v.type === 'CAPACITY_EXCEEDED') continue; // 정원 초과는 컬럼 헤더에서 경고 (학생 개개인 테두리 도배 방지)
    for (const id of v.anonIds) {
      const list = map.get(id) ?? [];
      list.push(v);
      map.set(id, list);
    }
  }
  return map;
}
