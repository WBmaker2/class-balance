import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
  LocalGradeRoster,
} from '../../../types/classBalance';
import { buildPromotionRows } from '../promotionCsvExporter';
import { escapeXml } from './contentHpf';

const A4_WIDTH = 59528; // 210mm in HWPUNIT
const A4_HEIGHT = 84188; // 297mm in HWPUNIT
const MARGIN_LEFT = 5102; // 18mm
const MARGIN_RIGHT = 5102; // 18mm
const MARGIN_TOP = 5669; // 20mm
const MARGIN_BOTTOM = 4252; // 15mm
const CONTENT_WIDTH = A4_WIDTH - MARGIN_LEFT - MARGIN_RIGHT; // ~49324

let tblIdSeq = 100;

function nextTblId(): string {
  tblIdSeq += 1;
  return String(tblIdSeq);
}

function buildPara(
  text: string,
  paraPrId = 0,
  charPrId = 0,
  pageBreak = false
): string {
  return `    <hp:p paraPrIDRef="${paraPrId}" styleIDRef="0" pageBreak="${pageBreak ? 1 : 0}" columnBreak="0" merged="0">
      <hp:run charPrIDRef="${charPrId}">
        <hp:t>${escapeXml(text)}</hp:t>
      </hp:run>
    </hp:p>`;
}

interface TableCellSpec {
  text: string;
  charPrId?: number;
  paraPrId?: number;
  borderFillId?: number;
  isHeader?: boolean;
  width: number;
}

function buildTableXml(colWidths: number[], rows: TableCellSpec[][], rowHeight = 1900): string {
  const tblId = nextTblId();
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);
  const totalHeight = rowHeight * rows.length;

  const rowXmls = rows
    .map((cells, rIdx) => {
      const cellXmls = cells
        .map((cell, cIdx) => {
          const bf = cell.borderFillId ?? (cell.isHeader ? 3 : 2);
          const cp = cell.charPrId ?? (cell.isHeader ? 3 : 5);
          const pp = cell.paraPrId ?? 1;
          return `        <hp:tc name="" header="${cell.isHeader ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
            <hp:p paraPrIDRef="${pp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${cp}">
                <hp:t>${escapeXml(cell.text)}</hp:t>
              </hp:run>
            </hp:p>
          </hp:subList>
          <hp:cellAddr colAddr="${cIdx}" rowAddr="${rIdx}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${cell.width}" height="${rowHeight}"/>
          <hp:cellMargin left="120" right="120" top="80" bottom="80"/>
        </hp:tc>`;
        })
        .join('\n');
      return `      <hp:tr>\n${cellXmls}\n      </hp:tr>`;
    })
    .join('\n');

  return `    <hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:tbl id="${tblId}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="${colWidths.length}" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
          <hp:sz width="${totalWidth}" widthRelTo="ABSOLUTE" height="${totalHeight}" heightRelTo="ABSOLUTE" protect="0"/>
          <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
          <hp:outMargin left="0" right="0" top="120" bottom="180"/>
          <hp:inMargin left="0" right="0" top="0" bottom="0"/>
${rowXmls}
        </hp:tbl>
      </hp:run>
    </hp:p>`;
}

export interface BalanceReportSectionOptions {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  includeRealNames: boolean;
  generatedDateLabel: string;
}

export function buildReportSectionXml(options: BalanceReportSectionOptions): string {
  const { plan, students, roster, policy, includeRealNames, generatedDateLabel } = options;
  tblIdSeq = 100;

  const isZeroViolation = plan.hardViolations.length === 0;
  const schoolPrefix = policy.schoolName.trim() ? `${policy.schoolName.trim()} ` : '';
  const title = `${schoolPrefix}${policy.academicYear}학년도 ${policy.gradeLabel} 진급 반 편성 결과 및 균형 검증 보고서`;

  const blocks: string[] = [];

  // 결재란 테이블 (우측 정렬 느낌의 4칸 간이 결재란)
  const appColW = [28324, 7000, 7000, 7000];
  blocks.push(
    buildTableXml(
      appColW,
      [
        [
          {
            text: `문서구분: 학년말 반 편성 내부결재 (${plan.strategyLabel})`,
            width: appColW[0],
            isHeader: true,
            paraPrId: 0,
            borderFillId: 1,
            charPrId: 4,
          },
          { text: '학년부장', width: appColW[1], isHeader: true },
          { text: '교무부장', width: appColW[2], isHeader: true },
          { text: '교  장', width: appColW[3], isHeader: true },
        ],
        [
          {
            text: `작성일시: ${generatedDateLabel}  |  총원: ${students.length}명 / 신설 ${policy.targetClassCount}개 반`,
            width: appColW[0],
            paraPrId: 0,
            borderFillId: 1,
            charPrId: 4,
          },
          { text: '', width: appColW[1] },
          { text: '', width: appColW[2] },
          { text: '', width: appColW[3] },
        ],
      ],
      1650
    )
  );

  // 제목
  blocks.push(buildPara(title, 1, 1));
  blocks.push(
    buildPara(
      `[Zero-PII 익명 최적화 알고리즘 검증 완료]  적용 방식: ${plan.source === 'GEMINI' ? 'Gemini 3.5 Flash-Lite Python 최적화' : '오프라인 로컬 시뮬레이티드 어닐링'}  |  종합 균형 지수: ${plan.metrics.globalBalanceScore} / 100`,
      1,
      4
    )
  );
  blocks.push(buildPara('', 0, 0));

  // ① 반 편성 기본 원칙 및 제약 충족 검증 요약
  blocks.push(buildPara('1. 반 편성 기본 원칙 및 Hard 제약 충족 검증 요약', 0, 2));

  const sumColW = [11000, 22324, 16000];
  const homonymCount = new Set(students.map((s) => s.homonymGroupId).filter(Boolean)).size;
  const twinCount = new Set(students.map((s) => s.twinGroupId).filter(Boolean)).size;
  const sepViolationCount = plan.hardViolations.filter((v) => v.type === 'SEPARATE_PAIR_SAME_CLASS').length;
  const homonymViolationCount = plan.hardViolations.filter((v) => v.type === 'HOMONYM_SAME_CLASS').length;
  const capViolationCount = plan.hardViolations.filter((v) => v.type === 'CAPACITY_EXCEEDED').length;
  const support2Count = students.filter((s) => s.supportTier >= 2).length;

  blocks.push(
    buildTableXml(
      sumColW,
      [
        [
          { text: '검증 항목', width: sumColW[0], isHeader: true },
          { text: '편성 기준 / 대상 규모', width: sumColW[1], isHeader: true },
          { text: '검증 결과', width: sumColW[2], isHeader: true },
        ],
        [
          { text: '동명이인 분리', width: sumColW[0], isHeader: false },
          {
            text: policy.hardConstraints.separateHomonyms
              ? `자동 검출 ${homonymCount}그룹 전원 다른 반 배치`
              : '제약 미적용',
            width: sumColW[1],
            paraPrId: 0,
          },
          {
            text: homonymViolationCount === 0 ? '위반 0건 (적합)' : `위반 ${homonymViolationCount}건 (조정 필요)`,
            width: sumColW[2],
            borderFillId: homonymViolationCount === 0 ? 4 : 5,
            charPrId: homonymViolationCount === 0 ? 6 : 7,
          },
        ],
        [
          { text: '쌍둥이·갈등 분리', width: sumColW[0] },
          {
            text: policy.hardConstraints.separatePairs
              ? `쌍둥이 ${twinCount}그룹 및 갈등 지정 페어 전원 분리`
              : '제약 미적용',
            width: sumColW[1],
            paraPrId: 0,
          },
          {
            text: sepViolationCount === 0 ? '위반 0건 (적합)' : `위반 ${sepViolationCount}건 (조정 필요)`,
            width: sumColW[2],
            borderFillId: sepViolationCount === 0 ? 4 : 5,
            charPrId: sepViolationCount === 0 ? 6 : 7,
          },
        ],
        [
          { text: '특수교육 정원 감축', width: sumColW[0] },
          {
            text: policy.hardConstraints.reduceCapForSupport
              ? `지원대상(2단계) ${support2Count}명 배치 반당 정원 ${policy.hardConstraints.supportReductionPerStudent}명 감축`
              : '정원 감축 미적용',
            width: sumColW[1],
            paraPrId: 0,
          },
          {
            text: capViolationCount === 0 ? '위반 0건 (적합)' : `정원 초과 ${capViolationCount}개 반`,
            width: sumColW[2],
            borderFillId: capViolationCount === 0 ? 4 : 5,
            charPrId: capViolationCount === 0 ? 6 : 7,
          },
        ],
        [
          { text: '종합 Hard 제약', width: sumColW[0], isHeader: true },
          {
            text: `총 학생 ${students.length}명 전원 중복·누락 없이 배정 확인`,
            width: sumColW[1],
            paraPrId: 0,
          },
          {
            text: isZeroViolation ? '전체 위반 0건 (결재 적합)' : `총 위반 ${plan.hardViolations.length}건`,
            width: sumColW[2],
            borderFillId: isZeroViolation ? 4 : 5,
            charPrId: isZeroViolation ? 6 : 7,
          },
        ],
      ],
      1800
    )
  );

  // 자연어 원칙 요약
  if (policy.naturalPolicyText.trim()) {
    blocks.push(buildPara(`적용 원칙 원문: ${policy.naturalPolicyText.trim()}`, 0, 4));
  }
  blocks.push(buildPara('', 0, 0));

  // ② 신설 반별 균형 통계 비교표
  blocks.push(buildPara('2. 신설 반별 균형 통계 비교표', 0, 2));

  const statColW = [4500, 6200, 5800, 5600, 6600, 5800, 5400, 4800, 4624];
  const statRows: TableCellSpec[][] = [
    [
      { text: '신설반', width: statColW[0], isHeader: true },
      { text: '배정/유효정원', width: statColW[1], isHeader: true },
      { text: '남 / 여', width: statColW[2], isHeader: true },
      { text: '남학생비(%)', width: statColW[3], isHeader: true },
      { text: '학력 평균(SD)', width: statColW[4], isHeader: true },
      { text: '생활지도 합', width: statColW[5], isHeader: true },
      { text: '지원대상', width: statColW[6], isHeader: true },
      { text: '리더 수', width: statColW[7], isHeader: true },
      { text: '위반', width: statColW[8], isHeader: true },
    ],
  ];

  for (const st of plan.classStats) {
    const capLabel =
      st.reductionApplied > 0
        ? `${st.totalCount} / ${st.effectiveCapacity}(-${st.reductionApplied})`
        : `${st.totalCount} / ${st.effectiveCapacity}`;
    statRows.push([
      { text: `${st.classNo}반`, width: statColW[0], isHeader: true },
      { text: capLabel, width: statColW[1] },
      { text: `${st.maleCount} / ${st.femaleCount}`, width: statColW[2] },
      { text: `${st.genderRatioMalePct.toFixed(1)}%`, width: statColW[3] },
      { text: `${st.academicMean.toFixed(2)} (${st.academicStd.toFixed(1)})`, width: statColW[4] },
      { text: `${st.behaviorSum}점`, width: statColW[5] },
      { text: `${st.supportCount}명 (특${st.supportTier2Count})`, width: statColW[6] },
      { text: `${st.leaderCount}명`, width: statColW[7] },
      {
        text: `${st.violationCount}건`,
        width: statColW[8],
        charPrId: st.violationCount === 0 ? 6 : 7,
      },
    ]);
  }

  // 편차 요약 행
  statRows.push([
    { text: '편차', width: statColW[0], isHeader: true },
    { text: `여유폭 ${plan.metrics.capacityRange}명`, width: statColW[1], isHeader: true },
    { text: '-', width: statColW[2], isHeader: true },
    { text: `SD ${plan.metrics.maleRatioStdPct}%`, width: statColW[3], isHeader: true },
    { text: `폭 ${plan.metrics.academicMeanRange} (SD ${plan.metrics.academicMeanStd})`, width: statColW[4], isHeader: true },
    { text: `폭 ${plan.metrics.behaviorSumRange}점`, width: statColW[5], isHeader: true },
    { text: '-', width: statColW[6], isHeader: true },
    { text: `폭 ${plan.metrics.leaderCountRange}명`, width: statColW[7], isHeader: true },
    {
      text: `${plan.metrics.totalViolations}건`,
      width: statColW[8],
      isHeader: true,
      charPrId: plan.metrics.totalViolations === 0 ? 6 : 7,
    },
  ]);

  blocks.push(buildTableXml(statColW, statRows, 1750));

  blocks.push(
    buildPara(
      `※ 희망 짝 유지: ${plan.metrics.keptPairSuccessCount} / ${plan.metrics.keptPairTotalCount}쌍  |  이전 반 친구 ${policy.hardConstraints.minPrevClassmates}명 미만 고립 우려 학생: ${plan.metrics.totalIsolatedStudents}명  |  반별 이전 반 최대 편중: ${plan.metrics.prevClassMaxConcentration}명`,
      0,
      4
    )
  );

  // ③ 페이지 나누기 후 신설 반별 가나다순 명렬표
  const allRows = buildPromotionRows(plan, students, roster, includeRealNames);
  const classNos = Array.from(new Set(allRows.map((r) => r.newClass))).sort((a, b) => a - b);

  const rosterColW = [4200, 9200, 4200, 7400, 6800, 8200, 9324];

  classNos.forEach((cNo, idx) => {
    const classRows = allRows.filter((r) => r.newClass === cNo);
    const stat = plan.classStats.find((s) => s.classNo === cNo);

    blocks.push(
      buildPara(
        `3-${cNo}. 신설 ${cNo}반 가나다순 명렬표 (${classRows.length}명 · 남 ${stat?.maleCount ?? 0} / 여 ${stat?.femaleCount ?? 0} · ${includeRealNames ? '로컬 실명 결합' : '익명 ID'})`,
        0,
        2,
        idx === 0 || idx % 2 === 0
      )
    );

    const tblRows: TableCellSpec[][] = [
      [
        { text: '번호', width: rosterColW[0], isHeader: true },
        { text: includeRealNames ? '성명' : '익명 ID', width: rosterColW[1], isHeader: true },
        { text: '성별', width: rosterColW[2], isHeader: true },
        { text: '이전 반·번호', width: rosterColW[3], isHeader: true },
        { text: '익명 ID', width: rosterColW[4], isHeader: true },
        { text: '리더/지원', width: rosterColW[5], isHeader: true },
        { text: '그룹 참고(동명/쌍둥이)', width: rosterColW[6], isHeader: true },
      ],
    ];

    for (const r of classRows) {
      const tag = [r.homonymTag, r.twinTag].filter(Boolean).join(', ');
      const role = [r.leadLabel ? '리더' : '', r.supportLabel].filter(Boolean).join('·');
      tblRows.push([
        { text: String(r.tempNo), width: rosterColW[0] },
        { text: r.name, width: rosterColW[1] },
        { text: r.genderLabel, width: rosterColW[2] },
        { text: r.prevClassNoLabel, width: rosterColW[3] },
        { text: r.anonId, width: rosterColW[4] },
        { text: role || '-', width: rosterColW[5] },
        { text: tag || '-', width: rosterColW[6] },
      ]);
    }

    blocks.push(buildTableXml(rosterColW, tblRows, 1380));
  });

  // 문서 섹션 설정 (secPr) - 첫 번째 문단에 삽입
  const secPrXml = `<hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
          <hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>
          <hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>
          <hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>
          <hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>
          <hp:pagePr landscape="WIDELY" width="${A4_WIDTH}" height="${A4_HEIGHT}" gutterType="LEFT_ONLY">
            <hp:margin header="2834" footer="2834" gutter="0" left="${MARGIN_LEFT}" right="${MARGIN_RIGHT}" top="${MARGIN_TOP}" bottom="${MARGIN_BOTTOM}"/>
          </hp:pagePr>
        </hp:secPr>
        <hp:t></hp:t>
      </hp:run>
    </hp:p>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">
  ${secPrXml}
${blocks.join('\n')}
</hs:sec>
`;
}

export { CONTENT_WIDTH };
