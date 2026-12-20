import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { loadSampleGradeDataset } from '../data/sampleGradeData';
import { buildExcelWorkbookBytes } from '../services/export/excelWorkbookExporter';
import {
  generatePublicNoticeCsv,
  maskStudentName,
} from '../services/export/publicNoticeExporter';
import {
  inferPrevClassFromName,
  mergeSpreadsheetItems,
} from '../services/privacy/multiFileMerger';
import { verifyClassAssignment } from '../services/solver/balanceVerifier';
import { analyzeCrossDimensionalBias } from '../services/solver/crossBiasAnalyzer';
import {
  assignNewTransferIn,
  rebalanceAfterTransferOut,
} from '../services/solver/incrementalUpdater';
import {
  repairAssignmentLocally,
  solveClassBalanceLocally,
} from '../services/solver/localBalanceSolver';
import { recommendSwapsForStudent } from '../services/solver/swapRecommender';
import type { GradePolicy } from '../types/classBalance';

const basePolicy: GradePolicy = {
  targetClassCount: 7,
  gradeLabel: '6학년',
  schoolName: '테스트초',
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
    lockedClasses: [],
  },
  softWeights: {
    gender: 85,
    academic: 85,
    behavior: 90,
    leader: 75,
    prevClass: 55,
    friendKeep: 65,
    prevPrevAvoid: 40,
  },
  parsedSummaryLines: [],
};

describe('v3.0 features', () => {
  it('multiFileMerger: 파일명에서 반 번호를 추론하고 누락 반 경고를 검출한다', () => {
    expect(inferPrevClassFromName('5학년3반_기초자료.xlsx')).toBe(3);
    expect(inferPrevClassFromName('5-6반.csv')).toBe(6);
    expect(inferPrevClassFromName('class_2.xlsx')).toBe(2);

    const report = mergeSpreadsheetItems([
      {
        id: '1',
        fileName: '5학년1반.csv',
        sheetName: 'CSV',
        sheetNames: ['CSV'],
        inferredPrevClass: 1,
        enabled: true,
        headers: ['번호', '성명', '성별'],
        rows: [{ 번호: '1', 성명: '김하나', 성별: '여' }],
        detectedEncoding: 'UTF-8',
      },
      {
        id: '2',
        fileName: '5학년3반.csv',
        sheetName: 'CSV',
        sheetNames: ['CSV'],
        inferredPrevClass: 3,
        enabled: true,
        headers: ['번호', '성명', '성별'],
        rows: [{ 번호: '1', 성명: '박셋', 성별: '남' }],
        detectedEncoding: 'UTF-8',
      },
    ]);

    expect(report.totalRows).toBe(2);
    expect(report.missingClasses).toEqual([2]);
    expect(report.merged.rows[0]['이전반']).toBe('1');
    expect(report.merged.rows[1]['이전반']).toBe('3');
  });

  it('swapRecommender & lockedClasses: 위반 해소 추천 및 잠금 반 100% 보호', () => {
    const ds = loadSampleGradeDataset();
    const solved = solveClassBalanceLocally(ds.students, basePolicy, {
      iterations: 6000,
      restarts: 1,
    });
    const plan = solved.plans[0];
    expect(plan.hardViolations).toHaveLength(0);

    // Top-5 추천 동작 확인
    const firstStudent = plan.classAssignments[1][0];
    const recs = recommendSwapsForStudent(plan, firstStudent, ds.students, basePolicy, 5);
    expect(recs.length).toBeGreaterThan(0);
    expect(recs[0].newViolations).toBe(0);

    // 1반, 2반 잠금 후 repair 실행 시 1·2반 구성이 100% 동일하게 보존되는지 확인
    const locked1 = [...plan.classAssignments[1]].sort();
    const locked2 = [...plan.classAssignments[2]].sort();
    const lockedPolicy: GradePolicy = {
      ...basePolicy,
      hardConstraints: { ...basePolicy.hardConstraints, lockedClasses: [1, 2] },
    };
    const repaired = repairAssignmentLocally(plan.classAssignments, ds.students, lockedPolicy, 3000);
    expect([...repaired[1]].sort()).toEqual(locked1);
    expect([...repaired[2]].sort()).toEqual(locked2);
  });

  it('incrementalUpdater: 전입생 추가 및 전출 확정 제거가 최소 이동으로 동작한다', () => {
    const ds = loadSampleGradeDataset();
    const solved = solveClassBalanceLocally(ds.students, basePolicy, {
      iterations: 6000,
      restarts: 1,
    });
    const plan = solved.plans[0];

    const newStudent = {
      anonId: 'S211',
      prevClass: 0,
      gender: 'F' as const,
      academicScore: 78,
      academicTier: 3 as const,
      behaviorWeight: 0 as const,
      supportTier: 0 as const,
      leadFlag: false,
      separateWith: [],
      keepWith: [],
    };
    const inRes = assignNewTransferIn(plan, ds.students, newStudent, basePolicy);
    expect(inRes.recommendedClassNo).toBeGreaterThanOrEqual(1);
    expect(inRes.recommendedClassNo).toBeLessThanOrEqual(7);
    expect(inRes.newViolations).toBe(0);

    const outRes = rebalanceAfterTransferOut(plan, ds.students, ds.students[0].anonId, basePolicy);
    expect(outRes.removedFromClass).toBeGreaterThanOrEqual(1);
    expect(outRes.movedStudents.length).toBeLessThanOrEqual(1);
  });

  it('crossBiasAnalyzer: 성별×생활지도 편중 경보를 탐지한다', () => {
    const ds = loadSampleGradeDataset();
    const skewAssign: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
    // 모든 남학생 생활지도 고가중치를 1반으로 몰아 편중 유도
    ds.students.forEach((s, idx) => {
      if (s.gender === 'M' && s.behaviorWeight >= 2) skewAssign[1].push(s.anonId);
      else skewAssign[(idx % 6) + 2].push(s.anonId);
    });
    const verified = verifyClassAssignment(skewAssign, ds.students, basePolicy);
    const plan = {
      planId: 'skew',
      strategyKey: 'balanced' as const,
      strategyLabel: '편중 테스트',
      strategyDescription: '',
      source: 'LOCAL' as const,
      classAssignments: skewAssign,
      hardViolations: verified.hardViolations,
      classStats: verified.classStats,
      metrics: verified.metrics,
      createdAt: '',
    };
    const alerts = analyzeCrossDimensionalBias(plan, ds.students);
    expect(alerts.some((a) => a.dimension === 'GENDER_BEHAVIOR' && a.classNo === 1)).toBe(true);
  });

  it('publicNoticeExporter: 가운데 마스킹(김*준) 및 민감정보 0건 누출 검증', () => {
    expect(maskStudentName('김민준', 'MIDDLE')).toBe('김*준');
    expect(maskStudentName('이설', 'MIDDLE')).toBe('이*');
    expect(maskStudentName('남궁민수', 'MIDDLE')).toBe('남**수');
    expect(maskStudentName('김민준', 'TRAILING')).toBe('김**');
    expect(maskStudentName('김민준', 'NONE')).toBe('김민준');

    const ds = loadSampleGradeDataset();
    const solved = solveClassBalanceLocally(ds.students, basePolicy, {
      iterations: 3000,
      restarts: 1,
    });
    const csv = generatePublicNoticeCsv(
      solved.plans[0],
      ds.students,
      ds.roster,
      { numberingMode: 'INTEGRATED', transferOutLast: true, includeRealNames: true },
      'MIDDLE'
    );
    expect(csv).toContain('김*준');
    expect(csv).not.toContain('생활지도');
    expect(csv).not.toContain('학력');
    expect(csv).not.toContain('동명이인');
  });

  it('excelWorkbookExporter: 다중 시트 통합 .xlsx 워크북을 생성한다', async () => {
    const ds = loadSampleGradeDataset();
    const solved = solveClassBalanceLocally(ds.students, basePolicy, {
      iterations: 3000,
      restarts: 1,
    });
    const bytes = await buildExcelWorkbookBytes({
      plan: solved.plans[0],
      students: ds.students,
      roster: ds.roster,
      policy: basePolicy,
      exportOptions: { numberingMode: 'INTEGRATED', transferOutLast: true, includeRealNames: true },
      auditLogs: [],
    });

    const wb = XLSX.read(bytes, { type: 'array' });
    expect(wb.SheetNames).toContain('요약_균형검증');
    expect(wb.SheetNames).toContain('반별통계_5등급');
    expect(wb.SheetNames).toContain('이전반_교차표');
    expect(wb.SheetNames).toContain('전체명렬_나이스용');
    expect(wb.SheetNames).toContain('1반');
    expect(wb.SheetNames).toContain('7반');
    expect(wb.SheetNames).toContain('수동조정이력');
  });
});
