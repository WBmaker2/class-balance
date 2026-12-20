import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
  PlanStrategyKey,
  SoftWeights,
} from '../../types/classBalance';
import { buildVerifiedPlan, checkFeasibility, computeEffectiveCapacities } from './balanceVerifier';

/** 결정론적 시드 PRNG (Mulberry32) */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SolverState {
  k: number;
  students: AnonymizedStudent[];
  studentIdxById: Map<string, number>;
  assign: Int16Array; // studentIdx -> classNo (1..k)
  classCount: Int16Array;
  classMale: Int16Array;
  classAcadSum: Float64Array;
  classBehavSum: Int16Array;
  classHighBehav: Int16Array;
  classSupport2: Int16Array;
  classLead: Int16Array;
  classPrevCounts: Int16Array; // flat [c * prevCount + p]
  prevClasses: number[];
  prevIdxByVal: Map<number, number>;
  baseCap: number;
  reductionPer: number;
  separatePairs: Array<[number, number]>;
  keepPairs: Array<[number, number]>;
  homonymGroups: number[][];
  globalMaleRatio: number;
  globalAcadMean: number;
  globalBehavPerClass: number;
  globalLeadPerClass: number;
  policy: GradePolicy;
  weights: SoftWeights;
}

function createInitialState(
  students: AnonymizedStudent[],
  policy: GradePolicy,
  weights: SoftWeights,
  rng: () => number
): SolverState {
  const k = policy.targetClassCount;
  const n = students.length;
  const studentIdxById = new Map<string, number>();
  students.forEach((s, i) => studentIdxById.set(s.anonId, i));

  const prevClasses = Array.from(new Set(students.map((s) => s.prevClass))).sort((a, b) => a - b);
  const prevIdxByVal = new Map<number, number>();
  prevClasses.forEach((p, i) => prevIdxByVal.set(p, i));
  const numPrev = Math.max(1, prevClasses.length);

  // 중복 없는 분리/희망 페어
  const sepSet = new Set<string>();
  const separatePairs: Array<[number, number]> = [];
  const keepSet = new Set<string>();
  const keepPairs: Array<[number, number]> = [];
  const hMap = new Map<string, number[]>();

  let totalMale = 0;
  let totalAcad = 0;
  let totalBehav = 0;
  let totalLead = 0;
  let totalSupport2 = 0;

  for (let i = 0; i < n; i++) {
    const s = students[i];
    if (s.gender === 'M') totalMale += 1;
    totalAcad += s.academicScore;
    totalBehav += s.behaviorWeight;
    if (s.leadFlag) totalLead += 1;
    if (s.supportTier >= 2) totalSupport2 += 1;

    if (s.homonymGroupId) {
      const list = hMap.get(s.homonymGroupId) ?? [];
      list.push(i);
      hMap.set(s.homonymGroupId, list);
    }

    for (const otherId of s.separateWith) {
      const j = studentIdxById.get(otherId);
      if (j !== undefined && i !== j) {
        const key = i < j ? `${i}|${j}` : `${j}|${i}`;
        if (!sepSet.has(key)) {
          sepSet.add(key);
          separatePairs.push([Math.min(i, j), Math.max(i, j)]);
        }
      }
    }

    for (const otherId of s.keepWith) {
      const j = studentIdxById.get(otherId);
      if (j !== undefined && i !== j) {
        const key = i < j ? `${i}|${j}` : `${j}|${i}`;
        if (!keepSet.has(key)) {
          keepSet.add(key);
          keepPairs.push([Math.min(i, j), Math.max(i, j)]);
        }
      }
    }
  }

  const reductionPer = policy.hardConstraints.reduceCapForSupport
    ? policy.hardConstraints.supportReductionPerStudent
    : 0;
  const baseCap = Math.ceil((n + totalSupport2 * reductionPer) / k);

  const state: SolverState = {
    k,
    students,
    studentIdxById,
    assign: new Int16Array(n),
    classCount: new Int16Array(k + 1),
    classMale: new Int16Array(k + 1),
    classAcadSum: new Float64Array(k + 1),
    classBehavSum: new Int16Array(k + 1),
    classHighBehav: new Int16Array(k + 1),
    classSupport2: new Int16Array(k + 1),
    classLead: new Int16Array(k + 1),
    classPrevCounts: new Int16Array((k + 1) * numPrev),
    prevClasses,
    prevIdxByVal,
    baseCap,
    reductionPer,
    separatePairs,
    keepPairs,
    homonymGroups: Array.from(hMap.values()).filter((g) => g.length >= 2),
    globalMaleRatio: n > 0 ? totalMale / n : 0.5,
    globalAcadMean: n > 0 ? totalAcad / n : 75,
    globalBehavPerClass: totalBehav / k,
    globalLeadPerClass: totalLead / k,
    policy,
    weights,
  };

  // 계층적 초기 배정:
  // 1) supportTier >= 2 학생을 각 반에 분산 배치
  // 2) 동명이인 / 쌍둥이 / 분리 제약 많은 학생 우선 배치
  // 3) 나머지는 성별 + 학력 기준 지그재그(snake-draft)
  const support2Indices: number[] = [];
  const constrainedIndices: number[] = [];
  const regularIndices: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = students[i];
    if (s.supportTier >= 2) support2Indices.push(i);
    else if (s.homonymGroupId || s.twinGroupId || s.separateWith.length > 0) constrainedIndices.push(i);
    else regularIndices.push(i);
  }

  // 소폭 셔플로 재시작 다양성 확보
  const shuffle = (arr: number[]) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  };

  shuffle(support2Indices);
  constrainedIndices.sort(
    (a, b) =>
      students[b].separateWith.length +
      (students[b].homonymGroupId ? 2 : 0) -
      (students[a].separateWith.length + (students[a].homonymGroupId ? 2 : 0))
  );
  // 같은 학력대 내 셔플 후 성별·학력 순 정렬
  shuffle(regularIndices);
  regularIndices.sort((a, b) => {
    if (students[a].gender !== students[b].gender) {
      return students[a].gender === 'M' ? -1 : 1;
    }
    return students[b].academicScore - students[a].academicScore;
  });

  const addToClass = (idx: number, c: number) => {
    const s = students[idx];
    const pIdx = prevIdxByVal.get(s.prevClass) ?? 0;
    state.assign[idx] = c;
    state.classCount[c] += 1;
    if (s.gender === 'M') state.classMale[c] += 1;
    state.classAcadSum[c] += s.academicScore;
    state.classBehavSum[c] += s.behaviorWeight;
    if (s.behaviorWeight >= 3) state.classHighBehav[c] += 1;
    if (s.supportTier >= 2) state.classSupport2[c] += 1;
    if (s.leadFlag) state.classLead[c] += 1;
    state.classPrevCounts[c * numPrev + pIdx] += 1;
  };

  const countPlaceConflict = (idx: number, c: number): number => {
    const s = students[idx];
    let pen = 0;
    const effCap = state.baseCap - state.classSupport2[c] * state.reductionPer - (s.supportTier >= 2 ? state.reductionPer : 0);
    if (state.classCount[c] + 1 > effCap) pen += 1000;

    if (policy.hardConstraints.separatePairs) {
      for (const otherId of s.separateWith) {
        const j = studentIdxById.get(otherId);
        if (j !== undefined && state.assign[j] === c) pen += 500;
      }
    }
    if (policy.hardConstraints.separateHomonyms && s.homonymGroupId) {
      for (const group of state.homonymGroups) {
        if (group.includes(idx)) {
          for (const j of group) {
            if (j !== idx && state.assign[j] === c) pen += 500;
          }
        }
      }
    }
    if (
      s.supportTier >= 2 &&
      policy.hardConstraints.maxSupportTier2PerClass !== null &&
      state.classSupport2[c] + 1 > policy.hardConstraints.maxSupportTier2PerClass
    ) {
      pen += 400;
    }
    if (
      s.behaviorWeight >= 3 &&
      policy.hardConstraints.maxHighBehaviorPerClass !== null &&
      state.classHighBehav[c] + 1 > policy.hardConstraints.maxHighBehaviorPerClass
    ) {
      pen += 400;
    }
    return pen;
  };

  const pickBestClassGreedy = (idx: number, preferSpreadSupport = false): number => {
    let bestC = 1;
    let bestScore = Infinity;
    const offset = Math.floor(rng() * k);
    for (let t = 0; t < k; t++) {
      const c = ((t + offset) % k) + 1;
      const conflict = countPlaceConflict(idx, c);
      const effCap = Math.max(1, state.baseCap - state.classSupport2[c] * state.reductionPer);
      const loadRatio = state.classCount[c] / effCap;
      const supPenalty = preferSpreadSupport ? state.classSupport2[c] * 25 : 0;
      const behavPenalty = state.students[idx].behaviorWeight > 0 ? state.classBehavSum[c] * 0.4 : 0;
      const score = conflict + loadRatio * 10 + supPenalty + behavPenalty + rng() * 0.5;
      if (score < bestScore) {
        bestScore = score;
        bestC = c;
      }
    }
    return bestC;
  };

  // 특수교육대상자 먼저 고르게 배치
  for (const idx of support2Indices) {
    addToClass(idx, pickBestClassGreedy(idx, true));
  }
  // 제약 학생 배치
  for (const idx of constrainedIndices) {
    addToClass(idx, pickBestClassGreedy(idx, false));
  }
  // 나머지 학생 지그재그 배치 (빈 정원 고려)
  for (let i = 0; i < regularIndices.length; i++) {
    const idx = regularIndices[i];
    addToClass(idx, pickBestClassGreedy(idx, false));
  }

  return state;
}

function computeEnergy(state: SolverState): number {
  const { k, policy, weights } = state;
  const numPrev = Math.max(1, state.prevClasses.length);

  // 1) Hard violations (절대 가중치 1,000,000)
  let hardViolations = 0;

  for (let c = 1; c <= k; c++) {
    const effCap = Math.max(1, state.baseCap - state.classSupport2[c] * state.reductionPer);
    if (state.classCount[c] > effCap) {
      hardViolations += (state.classCount[c] - effCap) * 3;
    }
    if (
      policy.hardConstraints.maxSupportTier2PerClass !== null &&
      state.classSupport2[c] > policy.hardConstraints.maxSupportTier2PerClass
    ) {
      hardViolations += (state.classSupport2[c] - policy.hardConstraints.maxSupportTier2PerClass) * 2;
    }
    if (
      policy.hardConstraints.maxHighBehaviorPerClass !== null &&
      state.classHighBehav[c] > policy.hardConstraints.maxHighBehaviorPerClass
    ) {
      hardViolations += (state.classHighBehav[c] - policy.hardConstraints.maxHighBehaviorPerClass) * 2;
    }
  }

  if (policy.hardConstraints.separatePairs) {
    for (let i = 0; i < state.separatePairs.length; i++) {
      const [a, b] = state.separatePairs[i];
      if (state.assign[a] === state.assign[b]) hardViolations += 2;
    }
  }

  if (policy.hardConstraints.separateHomonyms) {
    for (const grp of state.homonymGroups) {
      for (let i = 0; i < grp.length; i++) {
        for (let j = i + 1; j < grp.length; j++) {
          if (state.assign[grp[i]] === state.assign[grp[j]]) hardViolations += 2;
        }
      }
    }
  }

  // 2) Soft objectives
  let genderLoss = 0;
  let acadLoss = 0;
  let behavLoss = 0;
  let leadLoss = 0;
  let prevVarLoss = 0;
  let isolatedCount = 0;
  let capImbalanceLoss = 0;

  const avgSlack = (k * state.baseCap - state.students.length) / k;
  const minFriends = policy.hardConstraints.minPrevClassmates;
  const targetPrevPerClass = state.students.length / (k * numPrev);

  for (let c = 1; c <= k; c++) {
    const cnt = Math.max(1, state.classCount[c]);
    const effCap = Math.max(1, state.baseCap - state.classSupport2[c] * state.reductionPer);
    const slack = effCap - state.classCount[c];
    capImbalanceLoss += (slack - avgSlack) * (slack - avgSlack);

    const maleRatio = state.classMale[c] / cnt;
    const gDiff = (maleRatio - state.globalMaleRatio) * 100; // % 단위
    genderLoss += gDiff * gDiff;

    const acadMean = state.classAcadSum[c] / cnt;
    const aDiff = acadMean - state.globalAcadMean;
    acadLoss += aDiff * aDiff;

    const bDiff = state.classBehavSum[c] - state.globalBehavPerClass;
    behavLoss += bDiff * bDiff;

    const lDiff = state.classLead[c] - state.globalLeadPerClass;
    leadLoss += lDiff * lDiff;

    const baseOff = c * numPrev;
    for (let p = 0; p < numPrev; p++) {
      const pCount = state.classPrevCounts[baseOff + p];
      const pDiff = pCount - targetPrevPerClass;
      prevVarLoss += pDiff * pDiff;
      if (minFriends > 0 && pCount > 0 && pCount - 1 < minFriends) {
        isolatedCount += pCount;
      }
    }
  }

  // 희망짝 미유지 페널티
  let missedKeep = 0;
  for (let i = 0; i < state.keepPairs.length; i++) {
    const [a, b] = state.keepPairs[i];
    if (state.assign[a] !== state.assign[b]) missedKeep += 1;
  }

  const wSum = Math.max(
    1,
    weights.gender + weights.academic + weights.behavior + weights.leader + weights.prevClass + weights.friendKeep
  );

  const softLoss =
    (weights.gender / wSum) * genderLoss * 4.5 +
    (weights.academic / wSum) * acadLoss * 35.0 +
    (weights.behavior / wSum) * behavLoss * 9.0 +
    (weights.leader / wSum) * leadLoss * 18.0 +
    (weights.prevClass / wSum) * prevVarLoss * 2.5 +
    (weights.friendKeep / wSum) * (missedKeep * 28.0 + isolatedCount * 16.0) +
    capImbalanceLoss * 1.5;

  return hardViolations * 100000 + softLoss;
}

function applyStudentMove(state: SolverState, idx: number, fromC: number, toC: number) {
  const s = state.students[idx];
  const pIdx = state.prevIdxByVal.get(s.prevClass) ?? 0;
  const numPrev = Math.max(1, state.prevClasses.length);

  state.assign[idx] = toC;

  state.classCount[fromC] -= 1;
  state.classCount[toC] += 1;

  if (s.gender === 'M') {
    state.classMale[fromC] -= 1;
    state.classMale[toC] += 1;
  }
  state.classAcadSum[fromC] -= s.academicScore;
  state.classAcadSum[toC] += s.academicScore;

  state.classBehavSum[fromC] -= s.behaviorWeight;
  state.classBehavSum[toC] += s.behaviorWeight;

  if (s.behaviorWeight >= 3) {
    state.classHighBehav[fromC] -= 1;
    state.classHighBehav[toC] += 1;
  }
  if (s.supportTier >= 2) {
    state.classSupport2[fromC] -= 1;
    state.classSupport2[toC] += 1;
  }
  if (s.leadFlag) {
    state.classLead[fromC] -= 1;
    state.classLead[toC] += 1;
  }
  state.classPrevCounts[fromC * numPrev + pIdx] -= 1;
  state.classPrevCounts[toC * numPrev + pIdx] += 1;
}

function runSimulatedAnnealing(
  students: AnonymizedStudent[],
  policy: GradePolicy,
  weights: SoftWeights,
  seed: number,
  iterations: number
): Record<number, string[]> {
  const rng = createSeededRng(seed);
  const state = createInitialState(students, policy, weights, rng);
  const n = students.length;
  const k = policy.targetClassCount;

  let currentEnergy = computeEnergy(state);
  let bestEnergy = currentEnergy;
  let bestAssign = Int16Array.from(state.assign);

  let temp = 800;
  const coolingRate = Math.pow(0.05 / temp, 1 / Math.max(1, iterations));

  for (let step = 0; step < iterations; step++) {
    const doRelocate = rng() < 0.25;

    if (doRelocate) {
      const idx = Math.floor(rng() * n);
      const fromC = state.assign[idx];
      const toC = Math.floor(rng() * k) + 1;
      if (fromC === toC) continue;

      applyStudentMove(state, idx, fromC, toC);
      const nextEnergy = computeEnergy(state);
      const delta = nextEnergy - currentEnergy;

      if (delta <= 0 || rng() < Math.exp(-delta / Math.max(0.01, temp))) {
        currentEnergy = nextEnergy;
        if (currentEnergy < bestEnergy) {
          bestEnergy = currentEnergy;
          bestAssign = Int16Array.from(state.assign);
        }
      } else {
        applyStudentMove(state, idx, toC, fromC);
      }
    } else {
      const idxA = Math.floor(rng() * n);
      const idxB = Math.floor(rng() * n);
      if (idxA === idxB) continue;
      const cA = state.assign[idxA];
      const cB = state.assign[idxB];
      if (cA === cB) continue;

      applyStudentMove(state, idxA, cA, cB);
      applyStudentMove(state, idxB, cB, cA);
      const nextEnergy = computeEnergy(state);
      const delta = nextEnergy - currentEnergy;

      if (delta <= 0 || rng() < Math.exp(-delta / Math.max(0.01, temp))) {
        currentEnergy = nextEnergy;
        if (currentEnergy < bestEnergy) {
          bestEnergy = currentEnergy;
          bestAssign = Int16Array.from(state.assign);
        }
      } else {
        applyStudentMove(state, idxA, cB, cA);
        applyStudentMove(state, idxB, cA, cB);
      }
    }

    temp *= coolingRate;
  }

  // 최종 결과 맵 구성 (정원 여유 확인용 정렬 전)
  const assignments: Record<number, string[]> = {};
  for (let c = 1; c <= k; c++) assignments[c] = [];
  for (let i = 0; i < n; i++) {
    assignments[bestAssign[i]].push(students[i].anonId);
  }
  return assignments;
}

export interface StrategyPresetConfig {
  key: PlanStrategyKey;
  label: string;
  description: string;
  transformWeights: (base: SoftWeights) => SoftWeights;
  seedOffset: number;
}

const STRATEGY_PRESETS: StrategyPresetConfig[] = [
  {
    key: 'balanced',
    label: '안 A · 균형 최우선',
    description: '성비·학력 평균·생활지도 합계·리더 수의 반 간 분산을 고르게 최소화합니다.',
    transformWeights: (base) => ({ ...base }),
    seedOffset: 101,
  },
  {
    key: 'behaviorFirst',
    label: '안 B · 생활지도·지원 강화',
    description: '생활지도 가중치 합계와 지원·리더 분산을 최우선으로 균등 배정해 담임 부담 편차를 줄입니다.',
    transformWeights: (base) => ({
      gender: Math.max(20, Math.round(base.gender * 0.8)),
      academic: Math.max(20, Math.round(base.academic * 0.75)),
      behavior: 100,
      leader: Math.min(100, Math.round(base.leader * 1.25) + 15),
      prevClass: Math.max(10, Math.round(base.prevClass * 0.7)),
      friendKeep: Math.max(10, Math.round(base.friendKeep * 0.5)),
    }),
    seedOffset: 202,
  },
  {
    key: 'friendFirst',
    label: '안 C · 친구 적응 유지 강화',
    description: 'Hard 제약을 유지하면서 희망 짝 유지율과 이전 반 친구 최소 동반 기준을 극대화합니다.',
    transformWeights: (base) => ({
      gender: Math.max(25, Math.round(base.gender * 0.8)),
      academic: Math.max(25, Math.round(base.academic * 0.75)),
      behavior: Math.max(25, Math.round(base.behavior * 0.75)),
      leader: Math.max(15, Math.round(base.leader * 0.7)),
      prevClass: 15,
      friendKeep: 100,
    }),
    seedOffset: 303,
  },
];

/**
 * 오프라인 시뮬레이티드 어닐링 기반 3종 후보안(A/B/C) 생성
 */
export function solveClassBalanceLocally(
  students: AnonymizedStudent[],
  policy: GradePolicy,
  options?: { iterations?: number; restarts?: number }
): { feasible: boolean; conflictReasons: string[]; suggestions: string[]; plans: GradeAssignmentPlan[] } {
  const feasibility = checkFeasibility(students, policy);
  if (!feasibility.feasible) {
    return {
      feasible: false,
      conflictReasons: feasibility.reasons,
      suggestions: feasibility.suggestions,
      plans: [],
    };
  }

  const iterations = options?.iterations ?? Math.max(6000, Math.min(18000, students.length * 70));
  const restarts = options?.restarts ?? 2;
  const studentMap = new Map(students.map((s) => [s.anonId, s]));

  const plans: GradeAssignmentPlan[] = STRATEGY_PRESETS.map((preset) => {
    const weights = preset.transformWeights(policy.softWeights);
    let bestPlan: GradeAssignmentPlan | null = null;

    for (let r = 0; r < restarts; r++) {
      const seed = 20260201 + preset.seedOffset * 97 + r * 1319;
      const assignment = runSimulatedAnnealing(students, policy, weights, seed, iterations);

      // 안전장치: 만약 특수교육 반 정원 감축 등으로 극히 드물게 정원 초과가 남았는지 확인
      const plan = buildVerifiedPlan({
        planId: `local-${preset.key}`,
        strategyKey: preset.key,
        strategyLabel: preset.label,
        strategyDescription: preset.description,
        source: 'LOCAL',
        classAssignments: assignment,
        students,
        policy,
        note: `오프라인 시뮬레이티드 어닐링 (${iterations.toLocaleString()}회 탐색 × ${restarts}회 재시작)`,
      });

      if (
        !bestPlan ||
        plan.hardViolations.length < bestPlan.hardViolations.length ||
        (plan.hardViolations.length === bestPlan.hardViolations.length &&
          plan.metrics.globalBalanceScore > bestPlan.metrics.globalBalanceScore)
      ) {
        bestPlan = plan;
      }

      if (bestPlan.hardViolations.length === 0 && bestPlan.metrics.globalBalanceScore >= 96) {
        break;
      }
    }

    // 최종 확인: 정원 정보만 정확히 재계산된 상태 유지
    computeEffectiveCapacities(bestPlan!.classAssignments, studentMap, policy, students.length);
    return bestPlan!;
  });

  return {
    feasible: true,
    conflictReasons: [],
    suggestions: [],
    plans,
  };
}
