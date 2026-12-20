import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
  PlanStrategyKey,
  SoftWeights,
} from '../../types/classBalance';
import {
  buildVerifiedPlan,
  checkFeasibility,
  getEffectiveTwinMode,
  isEffectiveSeparatePair,
} from './balanceVerifier';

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
  assign: Int16Array;
  pinnedMask: Uint8Array;
  movableIndices: number[];
  classCount: Int16Array;
  classMale: Int16Array;
  classAcadSum: Float64Array;
  classTierCounts: Int16Array; // flat [c * 5 + (tier - 1)]
  classBehavSum: Int16Array;
  classHighBehav: Int16Array;
  classSupport2: Int16Array;
  classLead: Int16Array;
  classPrevCounts: Int16Array;
  classPrevPrevCounts: Int16Array;
  prevClasses: number[];
  prevIdxByVal: Map<number, number>;
  numPrevPrev: number;
  prevPrevIdxByVal: Map<number, number>;
  lockedSet: Set<number>;
  baseCap: number;
  reductionPer: number;
  separatePairs: Array<[number, number]>;
  twinKeepPairs: Array<[number, number]>;
  keepPairs: Array<[number, number]>;
  homonymGroups: number[][];
  globalMaleRatio: number;
  globalAcadMean: number;
  globalTierPerClass: Float64Array;
  globalBehavPerClass: number;
  globalLeadPerClass: number;
  policy: GradePolicy;
  weights: SoftWeights;
}

function buildStateFromAssignment(
  students: AnonymizedStudent[],
  policy: GradePolicy,
  weights: SoftWeights,
  initialAssign?: Int16Array
): SolverState {
  const k = policy.targetClassCount;
  const n = students.length;
  const studentIdxById = new Map<string, number>();
  students.forEach((s, i) => studentIdxById.set(s.anonId, i));

  const prevClasses = Array.from(new Set(students.map((s) => s.prevClass))).sort((a, b) => a - b);
  const prevIdxByVal = new Map<number, number>();
  prevClasses.forEach((p, i) => prevIdxByVal.set(p, i));
  const numPrev = Math.max(1, prevClasses.length);

  const prevPrevClasses = Array.from(
    new Set(students.map((s) => s.prevPrevClass).filter((v): v is number => v !== undefined && v >= 1))
  ).sort((a, b) => a - b);
  const prevPrevIdxByVal = new Map<number, number>();
  prevPrevClasses.forEach((p, i) => prevPrevIdxByVal.set(p, i));
  const numPrevPrev = Math.max(1, prevPrevClasses.length);
  const lockedSet = new Set(policy.hardConstraints.lockedClasses ?? []);

  const sepSet = new Set<string>();
  const separatePairs: Array<[number, number]> = [];
  const twinKeepSet = new Set<string>();
  const twinKeepPairs: Array<[number, number]> = [];
  const keepSet = new Set<string>();
  const keepPairs: Array<[number, number]> = [];
  const hMap = new Map<string, number[]>();
  const twinMap = new Map<string, number[]>();

  let totalMale = 0;
  let totalAcad = 0;
  let totalBehav = 0;
  let totalLead = 0;
  let totalSupport2 = 0;
  const totalTier = new Float64Array(5);

  const pinnedMask = new Uint8Array(n);
  const movableIndices: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = students[i];
    if (s.gender === 'M') totalMale += 1;
    totalAcad += s.academicScore;
    totalTier[s.academicTier - 1] += 1;
    totalBehav += s.behaviorWeight;
    if (s.leadFlag) totalLead += 1;
    if (s.supportTier >= 2) totalSupport2 += 1;

    const initClass = initialAssign ? initialAssign[i] : 0;
    if (
      (s.pinnedClass !== undefined && s.pinnedClass >= 1 && s.pinnedClass <= k) ||
      (initClass > 0 && lockedSet.has(initClass))
    ) {
      pinnedMask[i] = 1;
    } else {
      movableIndices.push(i);
    }

    if (s.homonymGroupId) {
      const list = hMap.get(s.homonymGroupId) ?? [];
      list.push(i);
      hMap.set(s.homonymGroupId, list);
    }

    if (s.twinGroupId && getEffectiveTwinMode(s.twinGroupId, policy) === 'KEEP') {
      const list = twinMap.get(s.twinGroupId) ?? [];
      list.push(i);
      twinMap.set(s.twinGroupId, list);
    }

    for (const otherId of s.separateWith) {
      const j = studentIdxById.get(otherId);
      if (j !== undefined && i !== j && isEffectiveSeparatePair(s, students[j], policy)) {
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

  for (const list of twinMap.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = Math.min(list[i], list[j]);
        const b = Math.max(list[i], list[j]);
        const key = `${a}|${b}`;
        if (!twinKeepSet.has(key)) {
          twinKeepSet.add(key);
          twinKeepPairs.push([a, b]);
        }
      }
    }
  }

  const globalTierPerClass = new Float64Array(5);
  for (let t = 0; t < 5; t++) globalTierPerClass[t] = totalTier[t] / k;

  const reductionPer = policy.hardConstraints.reduceCapForSupport
    ? policy.hardConstraints.supportReductionPerStudent
    : 0;
  const baseCap = Math.ceil((n + totalSupport2 * reductionPer) / k);

  const state: SolverState = {
    k,
    students,
    studentIdxById,
    assign: initialAssign ? Int16Array.from(initialAssign) : new Int16Array(n),
    pinnedMask,
    movableIndices,
    classCount: new Int16Array(k + 1),
    classMale: new Int16Array(k + 1),
    classAcadSum: new Float64Array(k + 1),
    classTierCounts: new Int16Array((k + 1) * 5),
    classBehavSum: new Int16Array(k + 1),
    classHighBehav: new Int16Array(k + 1),
    classSupport2: new Int16Array(k + 1),
    classLead: new Int16Array(k + 1),
    classPrevCounts: new Int16Array((k + 1) * numPrev),
    classPrevPrevCounts: new Int16Array((k + 1) * numPrevPrev),
    prevClasses,
    prevIdxByVal,
    numPrevPrev,
    prevPrevIdxByVal,
    lockedSet,
    baseCap,
    reductionPer,
    separatePairs,
    twinKeepPairs,
    keepPairs,
    homonymGroups: Array.from(hMap.values()).filter((g) => g.length >= 2),
    globalMaleRatio: n > 0 ? totalMale / n : 0.5,
    globalAcadMean: n > 0 ? totalAcad / n : 75,
    globalTierPerClass,
    globalBehavPerClass: totalBehav / k,
    globalLeadPerClass: totalLead / k,
    policy,
    weights,
  };

  if (initialAssign) {
    for (let i = 0; i < n; i++) {
      let c = state.assign[i];
      if (state.pinnedMask[i] && students[i].pinnedClass !== undefined) c = students[i].pinnedClass!;
      if (c < 1 || c > k) c = (i % k) + 1;
      addToClass(state, i, c);
    }
  }

  return state;
}

function addToClass(state: SolverState, idx: number, c: number) {
  const s = state.students[idx];
  const pIdx = state.prevIdxByVal.get(s.prevClass) ?? 0;
  const numPrev = Math.max(1, state.prevClasses.length);
  state.assign[idx] = c;
  state.classCount[c] += 1;
  if (s.gender === 'M') state.classMale[c] += 1;
  state.classAcadSum[c] += s.academicScore;
  state.classTierCounts[c * 5 + (s.academicTier - 1)] += 1;
  state.classBehavSum[c] += s.behaviorWeight;
  if (s.behaviorWeight >= 3) state.classHighBehav[c] += 1;
  if (s.supportTier >= 2) state.classSupport2[c] += 1;
  if (s.leadFlag) state.classLead[c] += 1;
  state.classPrevCounts[c * numPrev + pIdx] += 1;
  if (s.prevPrevClass !== undefined) {
    const ppIdx = state.prevPrevIdxByVal.get(s.prevPrevClass);
    if (ppIdx !== undefined) state.classPrevPrevCounts[c * state.numPrevPrev + ppIdx] += 1;
  }
}

function createInitialState(
  students: AnonymizedStudent[],
  policy: GradePolicy,
  weights: SoftWeights,
  rng: () => number
): SolverState {
  const state = buildStateFromAssignment(students, policy, weights);
  const { k, studentIdxById } = state;
  const n = students.length;

  const pinnedIndices: number[] = [];
  const support2Indices: number[] = [];
  const constrainedIndices: number[] = [];
  const regularIndices: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = students[i];
    if (state.pinnedMask[i]) pinnedIndices.push(i);
    else if (s.supportTier >= 2) support2Indices.push(i);
    else if (
      s.homonymGroupId ||
      s.twinGroupId ||
      s.separateWith.length > 0 ||
      (s.excludedClasses && s.excludedClasses.length > 0)
    ) {
      constrainedIndices.push(i);
    } else {
      regularIndices.push(i);
    }
  }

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
      (students[b].excludedClasses?.length ?? 0) * 2 +
      (students[b].homonymGroupId ? 2 : 0) -
      (students[a].separateWith.length +
        (students[a].excludedClasses?.length ?? 0) * 2 +
        (students[a].homonymGroupId ? 2 : 0))
  );
  shuffle(regularIndices);
  regularIndices.sort((a, b) => {
    if (students[a].gender !== students[b].gender) {
      return students[a].gender === 'M' ? -1 : 1;
    }
    return students[b].academicScore - students[a].academicScore;
  });

  const countPlaceConflict = (idx: number, c: number): number => {
    const s = students[idx];
    let pen = 0;
    if (s.excludedClasses?.includes(c)) pen += 2000;

    const effCap =
      state.baseCap -
      state.classSupport2[c] * state.reductionPer -
      (s.supportTier >= 2 ? state.reductionPer : 0);
    if (state.classCount[c] + 1 > effCap) pen += 1000;

    if (policy.hardConstraints.separatePairs) {
      for (const otherId of s.separateWith) {
        const j = studentIdxById.get(otherId);
        if (
          j !== undefined &&
          state.assign[j] === c &&
          isEffectiveSeparatePair(s, students[j], policy)
        ) {
          pen += 500;
        }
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
    // 합반 쌍둥이 멤버가 이미 배치돼 있으면 같은 반 선호
    if (s.twinGroupId && getEffectiveTwinMode(s.twinGroupId, policy) === 'KEEP') {
      for (const [a, b] of state.twinKeepPairs) {
        const other = a === idx ? b : b === idx ? a : -1;
        if (other !== -1 && state.assign[other] > 0 && state.assign[other] !== c) {
          pen += 600;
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

  // 0) 고정 반 학생 우선 배치
  for (const idx of pinnedIndices) addToClass(state, idx, students[idx].pinnedClass!);
  // 1) 특수교육대상자 분산 배치
  for (const idx of support2Indices) addToClass(state, idx, pickBestClassGreedy(idx, true));
  // 2) 제약 학생 배치
  for (const idx of constrainedIndices) addToClass(state, idx, pickBestClassGreedy(idx, false));
  // 3) 나머지 학생 지그재그 배치
  for (const idx of regularIndices) addToClass(state, idx, pickBestClassGreedy(idx, false));

  return state;
}

function computeEnergy(state: SolverState): number {
  const { k, policy, weights } = state;
  const numPrev = Math.max(1, state.prevClasses.length);

  let hardViolations = 0;

  for (let c = 1; c <= k; c++) {
    const effCap = Math.max(1, state.baseCap - state.classSupport2[c] * state.reductionPer);
    if (state.classCount[c] > effCap) hardViolations += (state.classCount[c] - effCap) * 3;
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

  for (let i = 0; i < state.students.length; i++) {
    const s = state.students[i];
    const c = state.assign[i];
    if (s.pinnedClass !== undefined && s.pinnedClass >= 1 && s.pinnedClass <= k && c !== s.pinnedClass) {
      hardViolations += 5;
    }
    if (s.excludedClasses && s.excludedClasses.includes(c)) {
      hardViolations += 4;
    }
  }

  if (policy.hardConstraints.separatePairs) {
    for (let i = 0; i < state.separatePairs.length; i++) {
      const [a, b] = state.separatePairs[i];
      if (state.assign[a] === state.assign[b]) hardViolations += 2;
    }
  }

  for (let i = 0; i < state.twinKeepPairs.length; i++) {
    const [a, b] = state.twinKeepPairs[i];
    if (state.assign[a] !== state.assign[b]) hardViolations += 3;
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

  // Soft objectives
  let genderLoss = 0;
  let acadLoss = 0;
  let tierLoss = 0;
  let behavLoss = 0;
  let leadLoss = 0;
  let prevVarLoss = 0;
  let isolatedCount = 0;
  let capImbalanceLoss = 0;

  const avgSlack = (k * state.baseCap - state.students.length) / k;
  const minFriends = policy.hardConstraints.minPrevClassmates;
  const targetPrevPerClass = state.students.length / (k * numPrev);
  const balanceTiers = policy.hardConstraints.balanceAcademicTiers !== false;

  for (let c = 1; c <= k; c++) {
    const cnt = Math.max(1, state.classCount[c]);
    const effCap = Math.max(1, state.baseCap - state.classSupport2[c] * state.reductionPer);
    const slack = effCap - state.classCount[c];
    capImbalanceLoss += (slack - avgSlack) * (slack - avgSlack);

    const maleRatio = state.classMale[c] / cnt;
    const gDiff = (maleRatio - state.globalMaleRatio) * 100;
    genderLoss += gDiff * gDiff;

    const acadMean = state.classAcadSum[c] / cnt;
    const aDiff = acadMean - state.globalAcadMean;
    acadLoss += aDiff * aDiff;

    if (balanceTiers) {
      const tOff = c * 5;
      for (let t = 0; t < 5; t++) {
        const diff = state.classTierCounts[tOff + t] - state.globalTierPerClass[t];
        tierLoss += diff * diff;
      }
    }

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

  let missedKeep = 0;
  for (let i = 0; i < state.keepPairs.length; i++) {
    const [a, b] = state.keepPairs[i];
    if (state.assign[a] !== state.assign[b]) missedKeep += 1;
  }

  // 전전반(2년 연속) 동일 반 중복 쌍 수
  let prevPrevOverlap = 0;
  const ppW = weights.prevPrevAvoid ?? 0;
  if (ppW > 0 && state.prevPrevIdxByVal.size > 0) {
    for (let c = 1; c <= k; c++) {
      const ppOff = c * state.numPrevPrev;
      for (let p = 0; p < state.numPrevPrev; p++) {
        const cnt = state.classPrevPrevCounts[ppOff + p];
        if (cnt >= 2) prevPrevOverlap += (cnt * (cnt - 1)) / 2;
      }
    }
  }

  const wSum = Math.max(
    1,
    weights.gender + weights.academic + weights.behavior + weights.leader + weights.prevClass + weights.friendKeep + ppW
  );

  const softLoss =
    (weights.gender / wSum) * genderLoss * 4.5 +
    (weights.academic / wSum) * (acadLoss * 32.0 + tierLoss * 8.5) +
    (weights.behavior / wSum) * behavLoss * 9.0 +
    (weights.leader / wSum) * leadLoss * 18.0 +
    (weights.prevClass / wSum) * prevVarLoss * 2.5 +
    (weights.friendKeep / wSum) * (missedKeep * 28.0 + isolatedCount * 16.0) +
    (ppW / wSum) * prevPrevOverlap * 0.45 +
    capImbalanceLoss * 1.5;

  return hardViolations * 100000 + softLoss;
}

function applyStudentMove(state: SolverState, idx: number, fromC: number, toC: number) {
  const s = state.students[idx];
  const pIdx = state.prevIdxByVal.get(s.prevClass) ?? 0;
  const numPrev = Math.max(1, state.prevClasses.length);
  const tIdx = s.academicTier - 1;

  state.assign[idx] = toC;

  state.classCount[fromC] -= 1;
  state.classCount[toC] += 1;

  if (s.gender === 'M') {
    state.classMale[fromC] -= 1;
    state.classMale[toC] += 1;
  }
  state.classAcadSum[fromC] -= s.academicScore;
  state.classAcadSum[toC] += s.academicScore;

  state.classTierCounts[fromC * 5 + tIdx] -= 1;
  state.classTierCounts[toC * 5 + tIdx] += 1;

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
  if (s.prevPrevClass !== undefined) {
    const ppIdx = state.prevPrevIdxByVal.get(s.prevPrevClass);
    if (ppIdx !== undefined) {
      state.classPrevPrevCounts[fromC * state.numPrevPrev + ppIdx] -= 1;
      state.classPrevPrevCounts[toC * state.numPrevPrev + ppIdx] += 1;
    }
  }
}

function annealState(
  state: SolverState,
  rng: () => number,
  iterations: number,
  startTemp = 800
): Record<number, string[]> {
  const { k, movableIndices, students } = state;
  const mLen = movableIndices.length;
  if (mLen === 0) {
    const out: Record<number, string[]> = {};
    for (let c = 1; c <= k; c++) out[c] = [];
    for (let i = 0; i < students.length; i++) out[state.assign[i]].push(students[i].anonId);
    return out;
  }

  let currentEnergy = computeEnergy(state);
  let bestEnergy = currentEnergy;
  let bestAssign = Int16Array.from(state.assign);

  let temp = startTemp;
  const coolingRate = Math.pow(0.05 / temp, 1 / Math.max(1, iterations));

  for (let step = 0; step < iterations; step++) {
    const doRelocate = rng() < 0.25;

    if (doRelocate) {
      const idx = movableIndices[Math.floor(rng() * mLen)];
      const fromC = state.assign[idx];
      const toC = Math.floor(rng() * k) + 1;
      if (fromC === toC || state.lockedSet.has(toC)) continue;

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
      const idxA = movableIndices[Math.floor(rng() * mLen)];
      const idxB = movableIndices[Math.floor(rng() * mLen)];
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

  const assignments: Record<number, string[]> = {};
  for (let c = 1; c <= k; c++) assignments[c] = [];
  for (let i = 0; i < students.length; i++) {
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
    description: '성비·학력 평균/등급·생활지도 합계·리더 수의 반 간 분산을 고르게 최소화합니다.',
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

export interface SolverProgressEvent {
  progressPct: number;
  stageLabel: string;
  bestViolations: number;
}

/**
 * 기존 배정안(Gemini 결과 또는 수동 수정 후 위반 발생 상태)을
 * 최소한의 변경으로 Hard 위반 0건 + 균형 상태로 수선 (Hybrid Auto-Repair)
 */
export function repairAssignmentLocally(
  existingAssignments: Record<number, string[]>,
  students: AnonymizedStudent[],
  policy: GradePolicy,
  iterations = 6000
): Record<number, string[]> {
  const k = policy.targetClassCount;
  const studentIdxById = new Map<string, number>();
  students.forEach((s, i) => studentIdxById.set(s.anonId, i));

  const initialAssign = new Int16Array(students.length);
  for (let c = 1; c <= k; c++) {
    for (const id of existingAssignments[c] ?? []) {
      const idx = studentIdxById.get(id);
      if (idx !== undefined && initialAssign[idx] === 0) initialAssign[idx] = c;
    }
  }
  for (let i = 0; i < students.length; i++) {
    if (initialAssign[i] === 0) {
      initialAssign[i] = students[i].pinnedClass ?? (i % k) + 1;
    }
  }

  const rng = createSeededRng(998877);
  const state = buildStateFromAssignment(students, policy, policy.softWeights, initialAssign);
  return annealState(state, rng, iterations, 500);
}

/**
 * 오프라인 시뮬레이티드 어닐링 기반 3종 후보안(A/B/C) 생성
 */
export function solveClassBalanceLocally(
  students: AnonymizedStudent[],
  policy: GradePolicy,
  options?: {
    iterations?: number;
    restarts?: number;
    onProgress?: (ev: SolverProgressEvent) => void;
    shouldCancel?: () => boolean;
  }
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

  const iterations = options?.iterations ?? Math.max(6000, Math.min(20000, students.length * 70));
  const restarts = options?.restarts ?? 2;
  const totalSteps = STRATEGY_PRESETS.length * restarts;
  let completedSteps = 0;
  let minViolations = Infinity;

  const plans: GradeAssignmentPlan[] = [];

  for (const preset of STRATEGY_PRESETS) {
    if (options?.shouldCancel?.()) break;
    const weights = preset.transformWeights(policy.softWeights);
    let bestPlan: GradeAssignmentPlan | null = null;

    for (let r = 0; r < restarts; r++) {
      if (options?.shouldCancel?.()) break;
      const seed = 20260201 + preset.seedOffset * 97 + r * 1319;
      const rng = createSeededRng(seed);
      const state = createInitialState(students, policy, weights, rng);
      const assignment = annealState(state, rng, iterations);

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

      minViolations = Math.min(minViolations, bestPlan.hardViolations.length);
      completedSteps += 1;
      options?.onProgress?.({
        progressPct: Math.min(100, Math.round((completedSteps / totalSteps) * 100)),
        stageLabel: `${preset.label} 탐색 중 (${r + 1}/${restarts})`,
        bestViolations: minViolations,
      });

      if (bestPlan.hardViolations.length === 0 && bestPlan.metrics.globalBalanceScore >= 97) {
        completedSteps += restarts - r - 1;
        break;
      }
    }

    if (bestPlan) plans.push(bestPlan);
  }

  return {
    feasible: true,
    conflictReasons: [],
    suggestions: [],
    plans,
  };
}
