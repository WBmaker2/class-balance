import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildBalanceReportHwpx } from '../services/export/balanceReportHwpxBuilder';
import {
  buildPromotionRows,
  generatePromotionCsv,
  sanitizeCsvFormulaCell,
} from '../services/export/promotionCsvExporter';
import { buildTeacherNoticeHwpx } from '../services/export/teacherNoticeHwpxBuilder';
import { anonymizeStudentRows } from '../services/privacy/gradeAnonymizer';
import { solveClassBalanceLocally } from '../services/solver/localBalanceSolver';
import type { GradePolicy } from '../types/classBalance';

describe('balanceReportHwpxBuilder, teacherNoticeHwpxBuilder & promotionCsvExporter', () => {
  it('결재용 HWPX(5등급표·교차표·조정로그 포함) 및 담임용 통보표 HWPX를 올바르게 생성한다', async () => {
    const dataset = anonymizeStudentRows([
      { prevClass: 1, prevNo: 1, name: '홍&길동', gender: 'M', academicScore: 92, behaviorWeight: 0, supportTier: 0, leadFlag: true, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '', transferOut: true },
      { prevClass: 1, prevNo: 2, name: '김<철수>', gender: 'M', academicScore: 72, behaviorWeight: 2, supportTier: 2, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
      { prevClass: 2, prevNo: 1, name: '이영희', gender: 'F', academicScore: 84, behaviorWeight: 1, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
      { prevClass: 2, prevNo: 2, name: '박민서', gender: 'F', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
    ]);

    const policy: GradePolicy = {
      targetClassCount: 2,
      gradeLabel: '6학년',
      schoolName: '한빛<초>',
      academicYear: 2027,
      naturalPolicyText: '동명이인 & 쌍둥이 분리',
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

    const solved = solveClassBalanceLocally(dataset.students, policy, {
      iterations: 2000,
      restarts: 1,
    });
    const plan = solved.plans[0];

    const bytes = await buildBalanceReportHwpx({
      plan,
      students: dataset.students,
      roster: dataset.roster,
      policy,
      exportOptions: {
        numberingMode: 'GENDER_SPLIT',
        transferOutLast: true,
        includeRealNames: true,
      },
      auditLogs: [
        {
          id: 'log-1',
          timestamp: '2026-12-20T07:00:00Z',
          planId: plan.planId,
          source: 'DRAG',
          anonIds: ['S001', 'S003'],
          summary: '홍&길동(1반) ↔ 이영희(2반)',
          reason: '협의회 조정',
        },
      ],
    });

    // mimetype 무압축 STORE 최우선 기록 확인
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    const nameLen = view.getUint16(26, true);
    expect(new TextDecoder().decode(bytes.subarray(30, 30 + nameLen))).toBe('mimetype');

    const zip = await JSZip.loadAsync(bytes);
    const sectionXml = await zip.file('Contents/section0.xml')?.async('text');
    expect(sectionXml).toContain('학력 5단계 구간 분포표');
    expect(sectionXml).toContain('이전 반 → 신설 반 교차 분포표');
    expect(sectionXml).toContain('협의회 수동 조정 및 변경 이력');
    expect(sectionXml).toContain('홍&amp;길동');
    expect(sectionXml).toContain('한빛&lt;초&gt;');

    // 담임용 개별 통보표 HWPX 검증
    const noticeBytes = await buildTeacherNoticeHwpx({
      plan,
      students: dataset.students,
      roster: dataset.roster,
      policy,
      exportOptions: { numberingMode: 'INTEGRATED', transferOutLast: true, includeRealNames: true },
    });
    const noticeZip = await JSZip.loadAsync(noticeBytes);
    const noticeXml = await noticeZip.file('Contents/section0.xml')?.async('text');
    expect(noticeXml).toContain('이전 1반 → 신설 6학년 진급 배정 통보표');
    expect(noticeXml).toContain('이전 2반 → 신설 6학년 진급 배정 통보표');
  });

  it('CSV 수식 인젝션 방어 및 남·여 분리/전출 후순위 번호 부여를 검증한다', () => {
    expect(sanitizeCsvFormulaCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvFormulaCell('+cmd')).toBe("'+cmd");
    expect(sanitizeCsvFormulaCell('김민준')).toBe('김민준');

    const dataset = anonymizeStudentRows([
      { prevClass: 1, prevNo: 1, name: '가가가', gender: 'F', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
      { prevClass: 1, prevNo: 2, name: '나나나', gender: 'M', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '', transferOut: true },
      { prevClass: 1, prevNo: 3, name: '다다다', gender: 'M', academicScore: 80, behaviorWeight: 0, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
    ]);

    const fakePlan = {
      planId: 'p1',
      strategyKey: 'balanced' as const,
      strategyLabel: '안 A',
      strategyDescription: '',
      source: 'LOCAL' as const,
      classAssignments: { 1: ['S001', 'S002', 'S003'] },
      hardViolations: [],
      classStats: [],
      metrics: {} as never,
      createdAt: '',
    };

    const rows = buildPromotionRows(fakePlan, dataset.students, dataset.roster, {
      numberingMode: 'GENDER_SPLIT',
      transferOutLast: true,
      includeRealNames: true,
    });
    // 남학생(다다다) → 여학생(가가가) → 전출예정자(나나나) 순서!
    expect(rows.map((r) => r.name)).toEqual(['다다다', '가가가', '나나나']);
    expect(rows.map((r) => r.tempNo)).toEqual([1, 2, 3]);

    const csv = generatePromotionCsv(fakePlan, dataset.students, dataset.roster, {
      numberingMode: 'GENDER_SPLIT',
      transferOutLast: true,
      includeRealNames: true,
    });
    expect(csv.startsWith('\uFEFF신설반,가번호,성명')).toBe(true);
    expect(csv).toContain('전출예정');
  });
});
