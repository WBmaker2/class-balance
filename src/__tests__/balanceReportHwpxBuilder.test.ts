import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildBalanceReportHwpx } from '../services/export/balanceReportHwpxBuilder';
import { generatePromotionCsv } from '../services/export/promotionCsvExporter';
import { anonymizeStudentRows } from '../services/privacy/gradeAnonymizer';
import { solveClassBalanceLocally } from '../services/solver/localBalanceSolver';
import type { GradePolicy } from '../types/classBalance';

describe('balanceReportHwpxBuilder & promotionCsvExporter', () => {
  it('HWPX ZIP 구조(mimetype 무압축 STORE 최우선)와 필수 XML 내용을 올바르게 생성한다', async () => {
    const dataset = anonymizeStudentRows([
      { prevClass: 1, prevNo: 1, name: '홍&길동', gender: 'M', academicScore: 90, behaviorWeight: 0, supportTier: 0, leadFlag: true, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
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
    expect(solved.feasible).toBe(true);
    const plan = solved.plans[0];

    const bytes = await buildBalanceReportHwpx({
      plan,
      students: dataset.students,
      roster: dataset.roster,
      policy,
      includeRealNames: true,
    });

    // ZIP 로컬 파일 헤더 첫 번째 엔트리가 'mimetype'이고 compression method == 0 (STORE)인지 바이너리 확인
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50); // PK\x03\x04
    const compMethod = view.getUint16(8, true);
    const nameLen = view.getUint16(26, true);
    const firstFileName = new TextDecoder().decode(bytes.subarray(30, 30 + nameLen));
    expect(firstFileName).toBe('mimetype');
    expect(compMethod).toBe(0); // STORE

    // JSZip으로 재열기 및 필수 파일/XML 이스케이프 검증
    const zip = await JSZip.loadAsync(bytes);
    expect(await zip.file('mimetype')?.async('text')).toBe('application/hwp+zip');
    expect(zip.file('META-INF/container.xml')).not.toBeNull();
    expect(zip.file('Contents/content.hpf')).not.toBeNull();
    expect(zip.file('Contents/header.xml')).not.toBeNull();

    const sectionXml = await zip.file('Contents/section0.xml')?.async('text');
    expect(sectionXml).toBeTruthy();
    expect(sectionXml).toContain('<hp:tbl');
    expect(sectionXml).toContain('홍&amp;길동');
    expect(sectionXml).toContain('김&lt;철수&gt;');
    expect(sectionXml).toContain('한빛&lt;초&gt;');
    expect(sectionXml).toContain('pageBreak="1"');

    // CSV 출력 검증 (UTF-8 BOM + 가나다순 가번호)
    const csv = generatePromotionCsv(plan, dataset.students, dataset.roster, true);
    expect(csv.startsWith('\uFEFF신설반,가번호,성명')).toBe(true);
    expect(csv).toContain('홍&길동');
    expect(csv).toContain('이영희');
  });
});
