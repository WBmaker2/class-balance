import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
} from '../../types/classBalance';
import { verifyClassAssignment } from './balanceVerifier';

export interface TransferInResult {
  recommendedClassNo: number;
  classAssignments: Record<number, string[]>;
  newViolations: number;
  newBalanceScore: number;
  scoreDelta: number;
  candidates: Array<{
    classNo: number;
    newViolations: number;
    newBalanceScore: number;
  }>;
}

/**
 * 2월 말 신규 전입생 1명 추가 시 기존 배정을 전혀 흔들지 않고
 * 가장 균형 영향이 적고 위반 0건인 신설 반을 자동 추천
 */
export function assignNewTransferIn(
  plan: GradeAssignmentPlan,
  existingStudents: AnonymizedStudent[],
  newStudent: AnonymizedStudent,
  policy: GradePolicy
): TransferInResult {
  const locked = new Set(policy.hardConstraints.lockedClasses ?? []);
  const allStudents = [...existingStudents, newStudent];
  const candidates: Array<{
    classNo: number;
    newViolations: number;
    newBalanceScore: number;
    assignments: Record<number, string[]>;
  }> = [];

  for (let c = 1; c <= policy.targetClassCount; c++) {
    if (locked.has(c) && newStudent.pinnedClass !== c) continue;
    const trial: Record<number, string[]> = {};
    for (let k = 1; k <= policy.targetClassCount; k++) {
      trial[k] = [...(plan.classAssignments[k] ?? [])];
    }
    trial[c].push(newStudent.anonId);

    const verified = verifyClassAssignment(trial, allStudents, policy);
    candidates.push({
      classNo: c,
      newViolations: verified.hardViolations.length,
      newBalanceScore: verified.metrics.globalBalanceScore,
      assignments: trial,
    });
  }

  candidates.sort(
    (a, b) =>
      a.newViolations - b.newViolations ||
      b.newBalanceScore - a.newBalanceScore
  );

  const best = candidates[0] ?? {
    classNo: 1,
    newViolations: 0,
    newBalanceScore: plan.metrics.globalBalanceScore,
    assignments: { ...plan.classAssignments, 1: [...(plan.classAssignments[1] ?? []), newStudent.anonId] },
  };

  return {
    recommendedClassNo: best.classNo,
    classAssignments: best.assignments,
    newViolations: best.newViolations,
    newBalanceScore: best.newBalanceScore,
    scoreDelta: Math.round((best.newBalanceScore - plan.metrics.globalBalanceScore) * 10) / 10,
    candidates: candidates.map(({ classNo, newViolations, newBalanceScore }) => ({
      classNo,
      newViolations,
      newBalanceScore,
    })),
  };
}

export interface TransferOutRebalanceResult {
  removedFromClass: number;
  classAssignments: Record<number, string[]>;
  movedStudents: Array<{ anonId: string; from: number; to: number }>;
  newViolations: number;
  newBalanceScore: number;
}

/**
 * 전출 확정 학생 제거 후 정원 격차가 발생하면
 * 최소 이동(0명 또는 1명)으로 균형을 회복
 */
export function rebalanceAfterTransferOut(
  plan: GradeAssignmentPlan,
  existingStudents: AnonymizedStudent[],
  removedAnonId: string,
  policy: GradePolicy
): TransferOutRebalanceResult {
  const locked = new Set(policy.hardConstraints.lockedClasses ?? []);
  const remainingStudents = existingStudents.filter((s) => s.anonId !== removedAnonId);
  const nextAssignments: Record<number, string[]> = {};
  let removedFromClass = 0;

  for (let c = 1; c <= policy.targetClassCount; c++) {
    const ids = plan.classAssignments[c] ?? [];
    if (ids.includes(removedAnonId)) removedFromClass = c;
    nextAssignments[c] = ids.filter((id) => id !== removedAnonId);
  }

  let bestAssignments = nextAssignments;
  let bestVerify = verifyClassAssignment(nextAssignments, remainingStudents, policy);
  const movedStudents: Array<{ anonId: string; from: number; to: number }> = [];

  // 제거된 반의 여유 정원이 다른 반보다 2명 이상 벌어졌을 때만 최소 1명 이동 시도
  if (removedFromClass > 0 && !locked.has(removedFromClass)) {
    const targetStat = bestVerify.classStats.find((s) => s.classNo === removedFromClass);
    const fullest = [...bestVerify.classStats]
      .filter((s) => s.classNo !== removedFromClass && !locked.has(s.classNo))
      .sort((a, b) => a.effectiveCapacity - a.totalCount - (b.effectiveCapacity - b.totalCount))[0];

    if (
      targetStat &&
      fullest &&
      targetStat.effectiveCapacity - targetStat.totalCount -
        (fullest.effectiveCapacity - fullest.totalCount) >=
        2
    ) {
      let bestMove: { anonId: string; score: number; viols: number; assignments: Record<number, string[]> } | null = null;
      for (const candId of nextAssignments[fullest.classNo]) {
        const stu = remainingStudents.find((s) => s.anonId === candId);
        if (stu?.pinnedClass) continue;
        const trial: Record<number, string[]> = {};
        for (let c = 1; c <= policy.targetClassCount; c++) trial[c] = [...nextAssignments[c]];
        trial[fullest.classNo] = trial[fullest.classNo].filter((id) => id !== candId);
        trial[removedFromClass].push(candId);

        const v = verifyClassAssignment(trial, remainingStudents, policy);
        if (
          !bestMove ||
          v.hardViolations.length < bestMove.viols ||
          (v.hardViolations.length === bestMove.viols &&
            v.metrics.globalBalanceScore > bestMove.score)
        ) {
          bestMove = {
            anonId: candId,
            score: v.metrics.globalBalanceScore,
            viols: v.hardViolations.length,
            assignments: trial,
          };
        }
      }

      if (bestMove && bestMove.viols <= bestVerify.hardViolations.length) {
        bestAssignments = bestMove.assignments;
        bestVerify = verifyClassAssignment(bestAssignments, remainingStudents, policy);
        movedStudents.push({
          anonId: bestMove.anonId,
          from: fullest.classNo,
          to: removedFromClass,
        });
      }
    }
  }

  return {
    removedFromClass,
    classAssignments: bestAssignments,
    movedStudents,
    newViolations: bestVerify.hardViolations.length,
    newBalanceScore: bestVerify.metrics.globalBalanceScore,
  };
}
