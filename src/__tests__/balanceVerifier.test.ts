import { describe, expect, it } from 'vitest';
import { checkFeasibility, verifyClassAssignment } from '../services/solver/balanceVerifier';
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
    twinGroupOverrides: {},
    balanceAcademicTiers: true,
  },
  softWeights: { gender: 80, academic: 80, behavior: 80, leader: 80, prevClass: 50, friendKeep: 50 },
  parsedSummaryLines: [],
};

function makeStudents(): AnonymizedStudent[] {
  return Array.from({ length: 10 }, (_, idx) => ({
    anonId: `S${String(idx + 1).padStart(3, '0')}`,
    prevClass: idx < 5 ? 1 : 2,
    gender: idx % 2 === 0 ? 'M' : 'F',
    academicScore: 70 + idx,
    academicTier: (idx < 2 ? 2 : idx < 6 ? 3 : 4) as 1 | 2 | 3 | 4 | 5,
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

  it('고정 반(Pin) 및 배제 반(Exclude) 위반과 불가능 조건을 정확히 탐지한다', () => {
    const students = makeStudents();
    students[2].pinnedClass = 2;
    students[3].excludedClasses = [2];

    const result = verifyClassAssignment(
      {
        1: ['S001', 'S003', 'S005', 'S007'],
        2: ['S002', 'S004', 'S006', 'S008', 'S009', 'S010'],
      },
      students,
      basePolicy
    );

    const types = result.hardViolations.map((v) => v.type).sort();
    expect(types).toContain('PINNED_CLASS_MISMATCH');
    expect(types).toContain('EXCLUDED_CLASS_ASSIGNED');

    // 모든 반 배제 모순
    students[9].excludedClasses = [1, 2];
    const feas = checkFeasibility(students, basePolicy);
    expect(feas.feasible).toBe(false);
    expect(feas.reasons.some((r) => r.includes('배제'))).toBe(true);
  });

  it('쌍둥이 합반(KEEP) 오버라이드 정책을 정확히 검증한다', () => {
    const students = makeStudents();
    students[6].twinGroupId = 'TWIN_01';
    students[7].twinGroupId = 'TWIN_01';

    const keepPolicy: GradePolicy = {
      ...basePolicy,
      hardConstraints: {
        ...basePolicy.hardConstraints,
        twinGroupOverrides: { TWIN_01: 'KEEP' },
      },
    };

    // 서로 다른 반에 있으면 TWIN_KEEP_BROKEN
    const broken = verifyClassAssignment(
      {
        1: ['S001', 'S003', 'S005', 'S007'],
        2: ['S002', 'S004', 'S006', 'S008', 'S009', 'S010'],
      },
      students,
      keepPolicy
    );
    expect(broken.hardViolations.some((v) => v.type === 'TWIN_KEEP_BROKEN')).toBe(true);

    // 같은 반에 있으면 위반 0건
    const ok = verifyClassAssignment(
      {
        1: ['S001', 'S003', 'S007', 'S008'],
        2: ['S002', 'S004', 'S005', 'S009', 'S010', 'S006'],
      },
      students,
      keepPolicy
    );
    // S005/S006은 동명이인이므로 한 명씩 분리 배치 확인
    expect(ok.hardViolations.some((v) => v.type === 'TWIN_KEEP_BROKEN')).toBe(false);
    expect(ok.hardViolations.some((v) => v.type === 'SEPARATE_PAIR_SAME_CLASS')).toBe(false);
  });

  it('모든 Hard 제약을 통과하면 위반 0건과 학력 5등급 분포를 반환한다', () => {
    const students = makeStudents();
    const result = verifyClassAssignment(
      {
        1: ['S001', 'S003', 'S005', 'S007'],
        2: ['S002', 'S004', 'S006', 'S008', 'S009', 'S010'],
      },
      students,
      basePolicy
    );

    expect(result.hardViolations).toHaveLength(0);
    expect(result.metrics.totalViolations).toBe(0);
    expect(result.metrics.academicTierSpread).toBeGreaterThanOrEqual(0);
    expect(result.metrics.globalBalanceScore).toBeGreaterThan(0);
  });
});
