import { describe, expect, it } from 'vitest';
import { verifyClassAssignment } from '../services/solver/balanceVerifier';
import type { AnonymizedStudent, GradePolicy } from '../types/classBalance';

const basePolicy: GradePolicy = {
  targetClassCount: 2,
  gradeLabel: '6학년',
  schoolName: '테스트초',
  academicYear: 2027,
  naturalPolicyText: '',
  hardConstraints: {
    separateHomonyms: true,
    separatePairs: true,
    reduceCapForSupport: true,
    supportReductionPerStudent: 2,
    maxSupportTier2PerClass: null,
    maxHighBehaviorPerClass: null,
    minPrevClassmates: 1,
  },
  softWeights: { gender: 80, academic: 80, behavior: 80, leader: 80, prevClass: 50, friendKeep: 50 },
  parsedSummaryLines: [],
};

function makeStudents(): AnonymizedStudent[] {
  // 총 10명, 2개 반, 특수교육 1명(감축 2명)
  // baseCap = ceil((10 + 2) / 2) = 6
  // 특수교육 배치 반 유효 정원 = 6 - 2 = 4, 일반 반 = 6
  return Array.from({ length: 10 }, (_, idx) => ({
    anonId: `S${String(idx + 1).padStart(3, '0')}`,
    prevClass: idx < 5 ? 1 : 2,
    gender: idx % 2 === 0 ? 'M' : 'F',
    academicScore: 70 + idx,
    academicTier: 3,
    behaviorWeight: idx === 1 ? 2 : 0,
    supportTier: idx === 0 ? 2 : 0,
    leadFlag: idx === 2 || idx === 3,
    homonymGroupId: idx === 4 || idx === 5 ? 'HOMONYM_01' : undefined,
    separateWith: idx === 6 ? ['S008'] : idx === 7 ? ['S007'] : [],
    keepWith: idx === 8 ? ['S010'] : idx === 9 ? ['S009'] : [],
  }));
}

describe('balanceVerifier', () => {
  it('특수교육대상자 배치 반 정원 2명 감축 규칙 위반을 정확히 탐지한다', () => {
    const students = makeStudents();
    // 1반에 특수교육(S001) + 4명 = 5명 (유효정원 4명 초과!)
    const result = verifyClassAssignment(
      {
        1: ['S001', 'S002', 'S003', 'S005', 'S007'],
        2: ['S004', 'S006', 'S008', 'S009', 'S010'],
      },
      students,
      basePolicy
    );

    const capViolations = result.hardViolations.filter((v) => v.type === 'CAPACITY_EXCEEDED');
    expect(capViolations).toHaveLength(1);
    expect(capViolations[0].classNo).toBe(1);
    expect(result.classStats[0].effectiveCapacity).toBe(4);
    expect(result.classStats[0].reductionApplied).toBe(2);
    expect(result.classStats[1].effectiveCapacity).toBe(6);
  });

  it('동명이인 및 갈등 쌍 동일 반 배치 위반을 100% 탐지한다', () => {
    const students = makeStudents();
    // 1반: S001 포함 4명 (정원OK), 단 S005/S006(동명이인) 함께 배치
    // 2반: S007/S008(갈등 쌍) 함께 배치
    const result = verifyClassAssignment(
      {
        1: ['S001', 'S003', 'S005', 'S006'],
        2: ['S002', 'S004', 'S007', 'S008', 'S009', 'S010'],
      },
      students,
      basePolicy
    );

    const types = result.hardViolations.map((v) => v.type).sort();
    expect(types).toEqual(['HOMONYM_SAME_CLASS', 'SEPARATE_PAIR_SAME_CLASS']);
    expect(result.metrics.keptPairSuccessCount).toBe(1);
    expect(result.metrics.keptPairTotalCount).toBe(1);
  });

  it('모든 Hard 제약을 통과하면 위반 0건을 반환한다', () => {
    const students = makeStudents();
    const result = verifyClassAssignment(
      {
        1: ['S001', 'S003', 'S005', 'S007'], // 4명 (특수교육 1명 → 유효정원 4)
        2: ['S002', 'S004', 'S006', 'S008', 'S009', 'S010'], // 6명 (유효정원 6)
      },
      students,
      basePolicy
    );

    expect(result.hardViolations).toHaveLength(0);
    expect(result.metrics.totalViolations).toBe(0);
    expect(result.metrics.globalBalanceScore).toBeGreaterThan(0);
  });
});
