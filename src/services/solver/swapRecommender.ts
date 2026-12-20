import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
  SwapRecommendation,
} from '../../types/classBalance';
import { verifyClassAssignment } from './balanceVerifier';

/**
 * 선택된 학생에 대해 다른 반 학생과의 맞교환(SWAP) 및 정원 여유 반 이동(MOVE)을
 * 전수 평가하여 위반 해소 + 균형 향상 상위 Top-K 추천 목록을 반환
 */
export function recommendSwapsForStudent(
  plan: GradeAssignmentPlan,
  selectedAnonId: string,
  students: AnonymizedStudent[],
  policy: GradePolicy,
  topK = 5
): SwapRecommendation[] {
  const locked = new Set(policy.hardConstraints.lockedClasses ?? []);
  const studentMap = new Map(students.map((s) => [s.anonId, s]));
  const selected = studentMap.get(selectedAnonId);
  if (!selected) return [];

  let fromClass = -1;
  for (let c = 1; c <= policy.targetClassCount; c++) {
    if ((plan.classAssignments[c] ?? []).includes(selectedAnonId)) {
      fromClass = c;
      break;
    }
  }
  if (fromClass === -1 || locked.has(fromClass)) return [];

  const baseViolations = plan.hardViolations.length;
  const baseScore = plan.metrics.globalBalanceScore;
  const baseAcadStd = plan.metrics.academicMeanStd;
  const baseBehavStd = plan.metrics.behaviorSumStd;
  const baseGenderStd = plan.metrics.maleRatioStdPct;

  const results: SwapRecommendation[] = [];

  for (let targetC = 1; targetC <= policy.targetClassCount; targetC++) {
    if (targetC === fromClass || locked.has(targetC)) continue;
    const targetIds = plan.classAssignments[targetC] ?? [];
    const targetStat = plan.classStats.find((s) => s.classNo === targetC);

    // 1) 정원 여유가 있는 반으로 단순 이동 평가
    if (targetStat && targetStat.totalCount < targetStat.effectiveCapacity) {
      const trial: Record<number, string[]> = {};
      for (let c = 1; c <= policy.targetClassCount; c++) trial[c] = [...(plan.classAssignments[c] ?? [])];
      trial[fromClass] = trial[fromClass].filter((id) => id !== selectedAnonId);
      trial[targetC].push(selectedAnonId);

      const v = verifyClassAssignment(trial, students, policy);
      const deltaV = v.hardViolations.length - baseViolations;
      const deltaScore = Math.round((v.metrics.globalBalanceScore - baseScore) * 10) / 10;
      const reasons: string[] = [];
      if (deltaV < 0) reasons.push(`위반 ${Math.abs(deltaV)}건 해소`);
      if (v.metrics.academicMeanStd < baseAcadStd - 0.02) reasons.push('학력 편차 개선');
      if (v.metrics.behaviorSumStd < baseBehavStd - 0.05) reasons.push('생활지도 균형 개선');
      if (deltaScore > 0) reasons.push(`균형 +${deltaScore.toFixed(1)}`);

      results.push({
        kind: 'MOVE',
        targetClassNo: targetC,
        deltaViolations: deltaV,
        deltaBalanceScore: deltaScore,
        newViolations: v.hardViolations.length,
        newBalanceScore: v.metrics.globalBalanceScore,
        reasons: reasons.length > 0 ? reasons : [`${targetC}반 여유 정원 이동`],
      });
    }

    // 2) 대상 반 학생과 1:1 맞교환 평가 (성별/학력/생활지도 유사 후보 우선 빠르게 검증)
    for (const partnerId of targetIds) {
      const partner = studentMap.get(partnerId);
      if (!partner || partner.pinnedClass) continue;

      const trial: Record<number, string[]> = {};
      for (let c = 1; c <= policy.targetClassCount; c++) trial[c] = [...(plan.classAssignments[c] ?? [])];
      trial[fromClass] = trial[fromClass].map((id) => (id === selectedAnonId ? partnerId : id));
      trial[targetC] = trial[targetC].map((id) => (id === partnerId ? selectedAnonId : id));

      const v = verifyClassAssignment(trial, students, policy);
      const deltaV = v.hardViolations.length - baseViolations;
      const deltaScore = Math.round((v.metrics.globalBalanceScore - baseScore) * 10) / 10;
      if (deltaV > 0 && baseViolations === 0) continue; // 위반 없는 상태에서 새 위반 만드는 교환 제외

      const reasons: string[] = [];
      if (deltaV < 0) reasons.push(`위반 ${Math.abs(deltaV)}건 해소`);
      if (selected.gender === partner.gender) reasons.push('동성 교환(성비 유지)');
      if (v.metrics.maleRatioStdPct < baseGenderStd - 0.1) reasons.push('성비 편차 개선');
      if (v.metrics.academicMeanStd < baseAcadStd - 0.02) reasons.push('학력 편차 개선');
      if (v.metrics.behaviorSumStd < baseBehavStd - 0.05) reasons.push('생활지도 편차 개선');
      if (reasons.length === 0) reasons.push('제약 위반 0건 안전 교환');

      results.push({
        kind: 'SWAP',
        targetClassNo: targetC,
        partnerAnonId: partnerId,
        deltaViolations: deltaV,
        deltaBalanceScore: deltaScore,
        newViolations: v.hardViolations.length,
        newBalanceScore: v.metrics.globalBalanceScore,
        reasons,
      });
    }
  }

  results.sort(
    (a, b) =>
      a.deltaViolations - b.deltaViolations ||
      b.deltaBalanceScore - a.deltaBalanceScore
  );

  return results.slice(0, topK);
}
