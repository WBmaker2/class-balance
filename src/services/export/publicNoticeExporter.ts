import JSZip from 'jszip';
import type {
  AnonymizedStudent,
  ExportOptions,
  GradeAssignmentPlan,
  GradePolicy,
  LocalGradeRoster,
  NameMaskMode,
} from '../../types/classBalance';
import { buildPromotionRows, sanitizeCsvFormulaCell } from './promotionCsvExporter';
import { buildContainerXml, buildSettingsXml, buildVersionXml } from './templates/containerXml';
import { buildContentHpf, escapeXml } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';

/**
 * 신학기 발표용 이름 마스킹 (기본값: MIDDLE → 김*준)
 * - 민감 정보(학력·생활지도·지원·동명이인·쌍둥이·메모) 100% 제외 보장
 */
export function maskStudentName(name: string, mode: NameMaskMode = 'MIDDLE'): string {
  const clean = name.trim();
  if (mode === 'NONE' || clean.length <= 1) return clean;
  if (mode === 'TRAILING') {
    return `${clean[0]}${'*'.repeat(Math.max(1, clean.length - 1))}`;
  }
  // MIDDLE (가운데 마스킹: 2자는 김*, 3자는 김*준, 4자 이상은 남궁*수)
  if (clean.length === 2) return `${clean[0]}*`;
  return `${clean[0]}${'*'.repeat(clean.length - 2)}${clean[clean.length - 1]}`;
}

export interface PublicNoticeRow {
  newClass: number;
  tempNo: number;
  maskedName: string;
  genderLabel: '남' | '여';
  prevClassLabel: string;
}

export function buildPublicNoticeRows(
  plan: GradeAssignmentPlan,
  students: AnonymizedStudent[],
  roster: LocalGradeRoster,
  exportOptions: ExportOptions,
  maskMode: NameMaskMode = 'MIDDLE'
): PublicNoticeRow[] {
  const rows = buildPromotionRows(plan, students, roster, {
    ...exportOptions,
    includeRealNames: true,
  });

  return rows.map((r) => ({
    newClass: r.newClass,
    tempNo: r.tempNo,
    maskedName: maskStudentName(r.name, maskMode),
    genderLabel: r.genderLabel,
    prevClassLabel: `${r.prevClass}반`,
  }));
}

export function generatePublicNoticeCsv(
  plan: GradeAssignmentPlan,
  students: AnonymizedStudent[],
  roster: LocalGradeRoster,
  exportOptions: ExportOptions,
  maskMode: NameMaskMode = 'MIDDLE'
): string {
  const rows = buildPublicNoticeRows(plan, students, roster, exportOptions, maskMode);
  const header = '신설반,번호,성명(마스킹),성별,이전반';
  const lines = rows.map((r) =>
    [r.newClass, r.tempNo, r.maskedName, r.genderLabel, r.prevClassLabel]
      .map((v) => {
        const safe = sanitizeCsvFormulaCell(v);
        return safe.includes(',') ? `"${safe.replace(/"/g, '""')}"` : safe;
      })
      .join(',')
  );
  return `\uFEFF${header}\n${lines.join('\n')}\n`;
}

export async function buildPublicNoticeHwpx(params: {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  exportOptions: ExportOptions;
  maskMode?: NameMaskMode;
}): Promise<Uint8Array> {
  const { plan, students, roster, policy, exportOptions, maskMode = 'MIDDLE' } = params;
  const rows = buildPublicNoticeRows(plan, students, roster, exportOptions, maskMode);
  const classNos = Array.from(new Set(rows.map((r) => r.newClass))).sort((a, b) => a - b);
  const schoolPrefix = policy.schoolName.trim() ? `${policy.schoolName.trim()} ` : '';
  const title = `${schoolPrefix}${policy.academicYear}학년도 ${policy.gradeLabel} 진급 반 편성 안내표`;

  let tblSeq = 900;
  const blocks: string[] = [];
  const colW = [6500, 14500, 6500, 9500, 12324];

  classNos.forEach((cNo, idx) => {
    const clsRows = rows.filter((r) => r.newClass === cNo);
    tblSeq += 1;
    const trXml = [
      ['번호', '성명', '성별', '이전 반', '비고'].map((h, ci) => ({
        text: h,
        isHeader: true,
        w: colW[ci],
      })),
      ...clsRows.map((r) => [
        { text: String(r.tempNo), isHeader: false, w: colW[0] },
        { text: r.maskedName, isHeader: false, w: colW[1] },
        { text: r.genderLabel, isHeader: false, w: colW[2] },
        { text: r.prevClassLabel, isHeader: false, w: colW[3] },
        { text: '', isHeader: false, w: colW[4] },
      ]),
    ]
      .map(
        (cells, rIdx) => `      <hp:tr>
${cells
  .map(
    (c, cIdx) => `        <hp:tc name="" header="${c.isHeader ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${c.isHeader ? 3 : 2}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
            <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${c.isHeader ? 3 : 5}">
                <hp:t>${escapeXml(c.text)}</hp:t>
              </hp:run>
            </hp:p>
          </hp:subList>
          <hp:cellAddr colAddr="${cIdx}" rowAddr="${rIdx}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${c.w}" height="1500"/>
          <hp:cellMargin left="120" right="120" top="70" bottom="70"/>
        </hp:tc>`
  )
  .join('\n')}
      </hp:tr>`
      )
      .join('\n');

    blocks.push(`    <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="${idx > 0 ? 1 : 0}" columnBreak="0" merged="0">
      <hp:run charPrIDRef="1"><hp:t>${escapeXml(`${schoolPrefix}${policy.academicYear}학년도 ${policy.gradeLabel} ${cNo}반 명단`)}</hp:t></hp:run>
    </hp:p>`);
    blocks.push(`    <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="4"><hp:t>${escapeXml(`총 ${clsRows.length}명 · 개인정보 보호 마스킹 적용 (민감정보 제외)`)}</hp:t></hp:run>
    </hp:p>`);
    blocks.push(`    <hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:tbl id="${tblSeq}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${clsRows.length + 1}" colCnt="5" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
          <hp:sz width="${colW.reduce((a, b) => a + b, 0)}" widthRelTo="ABSOLUTE" height="${(clsRows.length + 1) * 1500}" heightRelTo="ABSOLUTE" protect="0"/>
          <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
          <hp:outMargin left="0" right="0" top="120" bottom="120"/>
          <hp:inMargin left="0" right="0" top="0" bottom="0"/>
${trXml}
        </hp:tbl>
      </hp:run>
    </hp:p>`);
  });

  const sectionXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">
  <hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="0">
      <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>
        <hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>
        <hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>
        <hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>
        <hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY">
          <hp:margin header="2834" footer="2834" gutter="0" left="5102" right="5102" top="5669" bottom="4252"/>
        </hp:pagePr>
      </hp:secPr>
      <hp:t></hp:t>
    </hp:run>
  </hp:p>
${blocks.join('\n')}
</hs:sec>`;

  const zip = new JSZip();
  zip.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', buildContainerXml());
  zip.file('version.xml', buildVersionXml());
  zip.file('settings.xml', buildSettingsXml());
  zip.file('Contents/content.hpf', buildContentHpf(title, new Date().toISOString()));
  zip.file('Contents/header.xml', buildHeaderXml());
  zip.file('Contents/section0.xml', sectionXml);

  return zip.generateAsync({
    type: 'uint8array',
    mimeType: 'application/hwp+zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export async function downloadPublicNoticeHwpx(params: {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  exportOptions: ExportOptions;
  maskMode?: NameMaskMode;
}): Promise<string> {
  const bytes = await buildPublicNoticeHwpx(params);
  const safeGrade = params.policy.gradeLabel.replace(/\s+/g, '');
  const filename = `${params.policy.academicYear}_${safeGrade}_신학기발표공고표_${params.maskMode ?? 'MIDDLE'}.hwpx`;
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/hwp+zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
