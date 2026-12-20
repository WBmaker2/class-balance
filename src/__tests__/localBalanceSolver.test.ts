import { describe, expect, it } from 'vitest';
import { loadSampleGradeDataset } from '../data/sampleGradeData';
import { anonymizeStudentRows, type RawStudentRow } from '../services/privacy/gradeAnonymizer';
import { verifyClassAssignment } from '../services/solver/balanceVerifier';
import {
  repairAssignmentLocally,
  solveClassBalanceLocally,
} from '../services/solver/localBalanceSolver';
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
        twinGroupOverrides: {},
        balanceAcademicTiers: true,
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

  it('고정 반(Pin)·배제 반(Exclude)·쌍둥이 합반(KEEP)을 동시에 준수한다', () => {
    const dataset = loadSampleGradeDataset();
    // S001은 3반 고정, S002는 1반 배제, TWIN_01은 합반 희망
    dataset.students[0].pinnedClass = 3;
    dataset.students[1].excludedClasses = [1, 2];

    const policy: GradePolicy = {
      targetClassCount: 7,
      gradeLabel: '6학년',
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
        minPrevClassmates: 2,
        twinGroupOverrides: { TWIN_01: 'KEEP' },
        balanceAcademicTiers: true,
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
    const plan = result.plans[0];
    expect(plan.hardViolations).toHaveLength(0);
    expect(plan.classAssignments[3]).toContain('S001');
    expect(plan.classAssignments[1]).not.toContain('S002');
    expect(plan.classAssignments[2]).not.toContain('S002');
  });

  it('repairAssignmentLocally가 인위적으로 주입한 위반 배정을 0건으로 수선한다', () => {
    const dataset = loadSampleGradeDataset();
    const policy: GradePolicy = {
      targetClassCount: 7,
      gradeLabel: '6학년',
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
        minPrevClassmates: 2,
      },
      softWeights: { gender: 80, academic: 80, behavior: 80, leader: 70, prevClass: 50, friendKeep: 60 },
      parsedSummaryLines: [],
    };

    // 일부러 모든 학생을 이전 반 그대로 몰아넣어 다수 위반 발생시킴
    const broken: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
    for (const s of dataset.students) {
      broken[s.prevClass].push(s.anonId);
    }
    const beforeCheck = verifyClassAssignment(broken, dataset.students, policy);
    expect(beforeCheck.hardViolations.length).toBeGreaterThan(0);

    const repaired = repairAssignmentLocally(broken, dataset.students, policy, 7000);
    const afterCheck = verifyClassAssignment(repaired, dataset.students, policy);
    expect(afterCheck.hardViolations).toHaveLength(0);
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
