import { describe, expect, it } from 'vitest';
import { loadSampleGradeDataset } from '../data/sampleGradeData';
import { anonymizeStudentRows, type RawStudentRow } from '../services/privacy/gradeAnonymizer';
import { solveClassBalanceLocally } from '../services/solver/localBalanceSolver';
import type { GradePolicy } from '../types/classBalance';

describe('localBalanceSolver', () => {
  it('210명 7개 반 모의 명단에서 후보안 3종 모두 Hard 위반 0건을 달성한다', () => {
    const dataset = loadSampleGradeDataset();
    const policy: GradePolicy = {
      targetClassCount: 7,
      gradeLabel: '6학년',
      schoolName: '도촌초',
      academicYear: 2027,
      naturalPolicyText: '',
      hardConstraints: {
        separateHomonyms: true,
        separatePairs: true,
        reduceCapForSupport: true,
        supportReductionPerStudent: 2,
        maxSupportTier2PerClass: 1,
        maxHighBehaviorPerClass: null,
        minPrevClassmates: 2,
      },
      softWeights: {
        gender: 85,
        academic: 85,
        behavior: 90,
        leader: 75,
        prevClass: 55,
        friendKeep: 65,
      },
      parsedSummaryLines: [],
    };

    const result = solveClassBalanceLocally(dataset.students, policy, {
      iterations: 9000,
      restarts: 2,
    });

    expect(result.feasible).toBe(true);
    expect(result.plans).toHaveLength(3);

    for (const plan of result.plans) {
      expect(plan.hardViolations).toHaveLength(0);
      expect(plan.metrics.totalViolations).toBe(0);
      expect(plan.metrics.globalBalanceScore).toBeGreaterThanOrEqual(80);
      const assignedTotal = Object.values(plan.classAssignments).reduce(
        (acc, ids) => acc + ids.length,
        0
      );
      expect(assignedTotal).toBe(210);
    }
  });

  it('200명 8개 반 오프라인 배정에서 Hard 위반 0건 해를 생성한다', () => {
    const rows: RawStudentRow[] = Array.from({ length: 200 }, (_, i) => ({
      prevClass: Math.floor(i / 25) + 1,
      prevNo: (i % 25) + 1,
      name: `학생${i + 1}`,
      gender: i % 2 === 0 ? 'M' : 'F',
      academicScore: 55 + ((i * 7) % 45),
      behaviorWeight: (i % 10 === 0 ? 3 : i % 6 === 0 ? 1 : 0) as 0 | 1 | 2 | 3,
      supportTier: (i === 5 || i === 80 ? 2 : 0) as 0 | 1 | 2,
      leadFlag: i % 12 === 0,
      twinGroupRaw: i === 2 || i === 3 ? 'TW1' : '',
      separateRaw: i === 10 ? ['1-20'] : [],
      keepRaw: i === 15 ? ['1-16'] : [],
      localNote: '',
    }));
    rows[0].name = '김동명';
    rows[50].name = '김동명';

    const dataset = anonymizeStudentRows(rows);
    const policy: GradePolicy = {
      targetClassCount: 8,
      gradeLabel: '5학년',
      schoolName: '',
      academicYear: 2027,
      naturalPolicyText: '',
      hardConstraints: {
        separateHomonyms: true,
        separatePairs: true,
        reduceCapForSupport: true,
        supportReductionPerStudent: 2,
        maxSupportTier2PerClass: 1,
        maxHighBehaviorPerClass: null,
        minPrevClassmates: 1,
      },
      softWeights: {
        gender: 80,
        academic: 80,
        behavior: 80,
        leader: 70,
        prevClass: 50,
        friendKeep: 60,
      },
      parsedSummaryLines: [],
    };

    const result = solveClassBalanceLocally(dataset.students, policy, {
      iterations: 8000,
      restarts: 2,
    });

    expect(result.feasible).toBe(true);
    expect(result.plans[0].hardViolations).toHaveLength(0);
    expect(result.plans[0].metrics.academicMeanStd).toBeLessThan(1.5);
  });

  it('동명이인 인원수가 목표 학급 수보다 많으면 feasible: false로 진단한다', () => {
    const rows: RawStudentRow[] = [
      { prevClass: 1, prevNo: 1, name: '김동명', gender: 'M', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
      { prevClass: 1, prevNo: 2, name: '김동명', gender: 'M', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
      { prevClass: 2, prevNo: 1, name: '김동명', gender: 'M', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
      { prevClass: 2, prevNo: 2, name: '박민수', gender: 'M', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
    ];
    const dataset = anonymizeStudentRows(rows);
    const result = solveClassBalanceLocally(dataset.students, {
      targetClassCount: 2,
      gradeLabel: '3학년',
      schoolName: '',
      academicYear: 2027,
      naturalPolicyText: '',
      hardConstraints: {
        separateHomonyms: true,
        separatePairs: true,
        reduceCapForSupport: false,
        supportReductionPerStudent: 0,
        maxSupportTier2PerClass: null,
        maxHighBehaviorPerClass: null,
        minPrevClassmates: 0,
      },
      softWeights: { gender: 50, academic: 50, behavior: 50, leader: 50, prevClass: 50, friendKeep: 50 },
      parsedSummaryLines: [],
    });

    expect(result.feasible).toBe(false);
    expect(result.conflictReasons.length).toBeGreaterThan(0);
  });
});
