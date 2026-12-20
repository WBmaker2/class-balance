import JSZip from 'jszip';
import type {
  AnonymizedStudent,
  ExportOptions,
  GradeAssignmentPlan,
  GradePolicy,
  LocalGradeRoster,
} from '../../types/classBalance';
import { buildPromotionRows } from './promotionCsvExporter';
import { buildContainerXml, buildSettingsXml, buildVersionXml } from './templates/containerXml';
import { buildContentHpf, escapeXml } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';

const A4_WIDTH = 59528;
const A4_HEIGHT = 84188;
const MARGIN_X = 5102;
const MARGIN_TOP = 5669;
const MARGIN_BOTTOM = 4252;

let noticeTblSeq = 500;

function para(text: string, paraPrId = 0, charPrId = 0, pageBreak = false): string {
  return `    <hp:p paraPrIDRef="${paraPrId}" styleIDRef="0" pageBreak="${pageBreak ? 1 : 0}" columnBreak="0" merged="0">
      <hp:run charPrIDRef="${charPrId}">
        <hp:t>${escapeXml(text)}</hp:t>
      </hp:run>
    </hp:p>`;
}

function buildNoticeTable(
  colWidths: number[],
  rows: Array<Array<{ text: string; isHeader?: boolean; charPrId?: number; paraPrId?: number }>>,
  rowHeight = 1480
): string {
  noticeTblSeq += 1;
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);
  const totalHeight = rowHeight * rows.length;

  const rowXmls = rows
    .map(
      (cells, rIdx) => `      <hp:tr>
${cells
  .map((c, cIdx) => {
    const bf = c.isHeader ? 3 : 2;
    const cp = c.charPrId ?? (c.isHeader ? 3 : 5);
    const pp = c.paraPrId ?? 1;
    return `        <hp:tc name="" header="${c.isHeader ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
            <hp:p paraPrIDRef="${pp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${cp}">
                <hp:t>${escapeXml(c.text)}</hp:t>
              </hp:run>
            </hp:p>
          </hp:subList>
          <hp:cellAddr colAddr="${cIdx}" rowAddr="${rIdx}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${colWidths[cIdx]}" height="${rowHeight}"/>
          <hp:cellMargin left="110" right="110" top="70" bottom="70"/>
        </hp:tc>`;
  })
  .join('\n')}
      </hp:tr>`
    )
    .join('\n');

  return `    <hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:tbl id="${noticeTblSeq}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="${colWidths.length}" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
          <hp:sz width="${totalWidth}" widthRelTo="ABSOLUTE" height="${totalHeight}" heightRelTo="ABSOLUTE" protect="0"/>
          <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
          <hp:outMargin left="0" right="0" top="120" bottom="160"/>
          <hp:inMargin left="0" right="0" top="0" bottom="0"/>
${rowXmls}
        </hp:tbl>
      </hp:run>
    </hp:p>`;
}

export interface BuildTeacherNoticeHwpxOptions {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  exportOptions: ExportOptions;
}

/**
 * 이전 반 담임교사 전달용 "우리 반 진급 배정 결과 개별 통보표" .hwpx 빌더
 * - 이전 반 1반~N반 각각 1페이지씩 배정 결과(신설 반·가번호·성명·특이사항) 수록
 */
export async function buildTeacherNoticeHwpx(
  options: BuildTeacherNoticeHwpxOptions
): Promise<Uint8Array> {
  const { plan, students, roster, policy, exportOptions } = options;
  const now = new Date();
  const dateLabel = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일`;
  const title = `${policy.academicYear}학년도 ${policy.gradeLabel} 이전 반 담임용 배정 결과 통보표`;
  noticeTblSeq = 500;

  const allRows = buildPromotionRows(plan, students, roster, exportOptions);
  const prevClasses = Array.from(new Set(allRows.map((r) => r.prevClass))).sort((a, b) => a - b);

  const blocks: string[] = [];
  const colW = [5200, 10200, 4800, 7200, 6200, 15724];
  const schoolPrefix = policy.schoolName.trim() ? `${policy.schoolName.trim()} ` : '';

  prevClasses.forEach((prevC, pageIdx) => {
    const myStudents = allRows
      .filter((r) => r.prevClass === prevC)
      .sort((a, b) => a.prevNo - b.prevNo);

    // 신설 반별 요약 카운트
    const distMap = new Map<number, number>();
    for (const r of myStudents) distMap.set(r.newClass, (distMap.get(r.newClass) ?? 0) + 1);
    const distSummary = Array.from(distMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([nc, cnt]) => `${nc}반 ${cnt}명`)
      .join(' · ');

    blocks.push(
      para(
        `${schoolPrefix}이전 ${prevC}반 → 신설 ${policy.gradeLabel} 진급 배정 통보표`,
        1,
        1,
        pageIdx > 0
      )
    );
    blocks.push(
      para(
        `기준안: ${plan.strategyLabel}  |  인원: ${myStudents.length}명  |  분산 현황: ${distSummary}`,
        1,
        4
      )
    );
    blocks.push(para(`작성일: ${dateLabel}  (담임교사 확인용 · 대외 유출 금지)`, 2, 4));

    const tblRows: Array<
      Array<{ text: string; isHeader?: boolean; charPrId?: number; paraPrId?: number }>
    > = [
      [
        { text: '이전번호', isHeader: true },
        { text: exportOptions.includeRealNames ? '성명' : '익명 ID', isHeader: true },
        { text: '성별', isHeader: true },
        { text: '신설 반', isHeader: true },
        { text: '가번호', isHeader: true },
        { text: '참고(동명/쌍둥이/지원/전출)', isHeader: true },
      ],
      ...myStudents.map((r) => {
        const notes = [
          r.homonymTag ? '동명' : '',
          r.twinTag ? '쌍둥이' : '',
          r.supportLabel,
          r.leadLabel ? '리더' : '',
          r.transferOut ? '전출예정' : '',
          r.pinLabel,
        ]
          .filter(Boolean)
          .join(' · ');
        return [
          { text: String(r.prevNo) },
          { text: r.name },
          { text: r.genderLabel },
          { text: `${r.newClass}반`, charPrId: 3 },
          { text: String(r.tempNo) },
          { text: notes || '-', paraPrId: 0 },
        ];
      }),
    ];

    blocks.push(buildNoticeTable(colW, tblRows, 1460));
  });

  const secPrXml = `<hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
          <hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>
          <hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>
          <hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>
          <hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>
          <hp:pagePr landscape="WIDELY" width="${A4_WIDTH}" height="${A4_HEIGHT}" gutterType="LEFT_ONLY">
            <hp:margin header="2834" footer="2834" gutter="0" left="${MARGIN_X}" right="${MARGIN_X}" top="${MARGIN_TOP}" bottom="${MARGIN_BOTTOM}"/>
          </hp:pagePr>
        </hp:secPr>
        <hp:t></hp:t>
      </hp:run>
    </hp:p>`;

  const sectionXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">
  ${secPrXml}
${blocks.join('\n')}
</hs:sec>
`;

  const zip = new JSZip();
  zip.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', buildContainerXml());
  zip.file('version.xml', buildVersionXml());
  zip.file('settings.xml', buildSettingsXml());
  zip.file('Contents/content.hpf', buildContentHpf(title, now.toISOString()));
  zip.file('Contents/header.xml', buildHeaderXml());
  zip.file('Contents/section0.xml', sectionXml);

  return zip.generateAsync({
    type: 'uint8array',
    mimeType: 'application/hwp+zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export async function downloadTeacherNoticeHwpx(
  options: BuildTeacherNoticeHwpxOptions
): Promise<string> {
  const bytes = await buildTeacherNoticeHwpx(options);
  const safeGrade = options.policy.gradeLabel.replace(/\s+/g, '');
  const filename = `${options.policy.academicYear}_${safeGrade}_담임용배정통보표_${options.plan.strategyKey}.hwpx`;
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
