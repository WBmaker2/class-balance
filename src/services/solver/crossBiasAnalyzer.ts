import type {
  AnonymizedStudent,
  CrossBiasAlert,
  GradeAssignmentPlan,
} from '../../types/classBalance';

/**
 * 단순 평균/합계 뒤에 숨은 2차원 교차 편중 진단기
 * 1) 성별 × 생활지도 가중치 편중
 * 2) 성별 × 학력 상위(4~5등급) 불균형
 * 3) 집중 생활지도 학생 대비 리더(또래멘토) 부족
 */
export function analyzeCrossDimensionalBias(
  plan: GradeAssignmentPlan,
  students: AnonymizedStudent[]
): CrossBiasAlert[] {
  const studentMap = new Map(students.map((s) => [s.anonId, s]));
  const alerts: CrossBiasAlert[] = [];

  // 전역 기준치
  const globalHighAcadMale = students.filter((s) => s.gender === 'M' && s.academicTier >= 4).length;
  const globalHighAcadFemale = students.filter((s) => s.gender === 'F' && s.academicTier >= 4).length;
  const globalHighAcadRatioDiff = Math.abs(globalHighAcadMale - globalHighAcadFemale) / Math.max(1, students.length);

  for (const stat of plan.classStats) {
    const ids = plan.classAssignments[stat.classNo] ?? [];
    const members = ids
      .map((id) => studentMap.get(id))
      .filter((s): s is AnonymizedStudent => s !== undefined);

    // 1) 성별 × 생활지도 가중치 편중
    const maleBehav = members
      .filter((m) => m.gender === 'M')
      .reduce((acc, m) => acc + m.behaviorWeight, 0);
    const femaleBehav = members
      .filter((m) => m.gender === 'F')
      .reduce((acc, m) => acc + m.behaviorWeight, 0);
    const totalBehav = maleBehav + femaleBehav;
    if (totalBehav >= 6) {
      const ratio = Math.max(maleBehav, femaleBehav) / totalBehav;
      if (ratio >= 0.78) {
        const skewedGender = maleBehav > femaleBehav ? '남학생' : '여학생';
        alerts.push({
          id: `GB_${stat.classNo}`,
          classNo: stat.classNo,
          dimension: 'GENDER_BEHAVIOR',
          severity: ratio >= 0.88 ? 'WARN' : 'INFO',
          message: `${stat.classNo}반 ${skewedGender} 생활지도 편중`,
          detail: `남 ${maleBehav}점 / 여 ${femaleBehav}점 (${Math.round(ratio * 100)}%가 ${skewedGender}에 집중)`,
        });
      }
    }

    // 2) 성별 × 학력 상위권(4~5등급) 격차
    const maleHigh = members.filter((m) => m.gender === 'M' && m.academicTier >= 4).length;
    const femaleHigh = members.filter((m) => m.gender === 'F' && m.academicTier >= 4).length;
    const highDiff = Math.abs(maleHigh - femaleHigh);
    if (highDiff >= 4 && globalHighAcadRatioDiff < 0.08) {
      const moreGender = maleHigh > femaleHigh ? '남학생' : '여학생';
      alerts.push({
        id: `GA_${stat.classNo}`,
        classNo: stat.classNo,
        dimension: 'GENDER_ACADEMIC',
        severity: highDiff >= 5 ? 'WARN' : 'INFO',
        message: `${stat.classNo}반 상위권 성별 격차 (${highDiff}명)`,
        detail: `학력 4~5등급: 남 ${maleHigh}명 / 여 ${femaleHigh}명 (${moreGender} 우세)`,
      });
    }

    // 3) 집중 생활지도 학생 대비 리더 수 부족
    if (stat.highBehaviorCount >= 2 && stat.leaderCount < stat.highBehaviorCount) {
      alerts.push({
        id: `LB_${stat.classNo}`,
        classNo: stat.classNo,
        dimension: 'LEADER_BEHAVIOR',
        severity: 'WARN',
        message: `${stat.classNo}반 집중지도 대비 리더 부족`,
        detail: `집중 생활지도 ${stat.highBehaviorCount}명 / 리더 ${stat.leaderCount}명`,
      });
    }
  }

  return alerts.sort((a, b) => (a.severity === 'WARN' ? -1 : 1) - (b.severity === 'WARN' ? -1 : 1));
}
