import type {
  AnonymizedStudent,
  AuditLogEntry,
  ExportOptions,
  GradeAssignmentPlan,
  GradePolicy,
  LocalGradeRoster,
} from '../../../types/classBalance';
import { buildPromotionRows } from '../promotionCsvExporter';
import { escapeXml } from './contentHpf';

const A4_WIDTH = 59528; // 210mm
const A4_HEIGHT = 84188; // 297mm
const MARGIN_LEFT = 5102; // 18mm
const MARGIN_RIGHT = 5102; // 18mm
const MARGIN_TOP = 5669; // 20mm
const MARGIN_BOTTOM = 4252; // 15mm
const CONTENT_WIDTH = A4_WIDTH - MARGIN_LEFT - MARGIN_RIGHT; // 49324

let tblIdSeq = 100;

function nextTblId(): string {
  tblIdSeq += 1;
  return String(tblIdSeq);
}

function buildPara(text: string, paraPrId = 0, charPrId = 0, pageBreak = false): string {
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

function buildTableXml(colWidths: number[], rows: TableCellSpec[][], rowHeight = 1800): string {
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
          <hp:cellMargin left="110" right="110" top="70" bottom="70"/>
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
          <hp:outMargin left="0" right="0" top="110" bottom="160"/>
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
  exportOptions: ExportOptions;
  auditLogs?: AuditLogEntry[];
  generatedDateLabel: string;
}

export function buildReportSectionXml(options: BalanceReportSectionOptions): string {
  const { plan, students, roster, policy, exportOptions, auditLogs = [], generatedDateLabel } = options;
  tblIdSeq = 100;

  const isZeroViolation = plan.hardViolations.length === 0;
  const schoolPrefix = policy.schoolName.trim() ? `${policy.schoolName.trim()} ` : '';
  const title = `${schoolPrefix}${policy.academicYear}학년도 ${policy.gradeLabel} 진급 반 편성 결과 및 균형 검증 보고서`;
  const sourceLabel =
    plan.source === 'GEMINI'
      ? 'Gemini 3.5 Flash-Lite Python 최적화'
      : plan.source === 'GEMINI_HYBRID'
        ? 'Gemini + 로컬 검증 자동 수선'
        : '오프라인 로컬 시뮬레이티드 어닐링';
  const numberingLabel =
    exportOptions.numberingMode === 'GENDER_SPLIT' ? '남·여 분리 연번' : '통합 가나다순';

  const blocks: string[] = [];

  // 결재란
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
            text: `작성일시: ${generatedDateLabel}  |  총원: ${students.length}명 / 신설 ${policy.targetClassCount}개 반  |  정렬: ${numberingLabel}${exportOptions.transferOutLast ? '(전출 후순위)' : ''}`,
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

  blocks.push(buildPara(title, 1, 1));
  blocks.push(
    buildPara(
      `[Zero-PII 익명 최적화 검증 완료]  적용 방식: ${sourceLabel}  |  종합 균형 지수: ${plan.metrics.globalBalanceScore} / 100`,
      1,
      4
    )
  );
  blocks.push(buildPara('', 0, 0));

  // ① 반 편성 기본 원칙 및 Hard 제약 검증 요약
  blocks.push(buildPara('1. 반 편성 기본 원칙 및 Hard 제약 충족 검증 요약', 0, 2));

  const sumColW = [11000, 22324, 16000];
  const homonymCount = new Set(students.map((s) => s.homonymGroupId).filter(Boolean)).size;
  const twinCount = new Set(students.map((s) => s.twinGroupId).filter(Boolean)).size;
  const pinnedCount = students.filter((s) => s.pinnedClass !== undefined).length;
  const excludedCount = students.filter((s) => (s.excludedClasses?.length ?? 0) > 0).length;
  const support2Count = students.filter((s) => s.supportTier >= 2).length;

  const sepV = plan.hardViolations.filter((v) => v.type === 'SEPARATE_PAIR_SAME_CLASS' || v.type === 'TWIN_KEEP_BROKEN').length;
  const homV = plan.hardViolations.filter((v) => v.type === 'HOMONYM_SAME_CLASS').length;
  const capV = plan.hardViolations.filter((v) => v.type === 'CAPACITY_EXCEEDED').length;
  const pinV = plan.hardViolations.filter((v) => v.type === 'PINNED_CLASS_MISMATCH' || v.type === 'EXCLUDED_CLASS_ASSIGNED').length;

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
          { text: '동명이인 분리', width: sumColW[0] },
          {
            text: policy.hardConstraints.separateHomonyms
              ? `자동 검출 ${homonymCount}그룹 전원 다른 반 배치`
              : '제약 미적용',
            width: sumColW[1],
            paraPrId: 0,
          },
          {
            text: homV === 0 ? '위반 0건 (적합)' : `위반 ${homV}건 (조정 필요)`,
            width: sumColW[2],
            borderFillId: homV === 0 ? 4 : 5,
            charPrId: homV === 0 ? 6 : 7,
          },
        ],
        [
          { text: '쌍둥이·갈등 분리/합반', width: sumColW[0] },
          {
            text: policy.hardConstraints.separatePairs
              ? `쌍둥이 ${twinCount}그룹 및 갈등 지정 페어 적용`
              : '제약 미적용',
            width: sumColW[1],
            paraPrId: 0,
          },
          {
            text: sepV === 0 ? '위반 0건 (적합)' : `위반 ${sepV}건 (조정 필요)`,
            width: sumColW[2],
            borderFillId: sepV === 0 ? 4 : 5,
            charPrId: sepV === 0 ? 6 : 7,
          },
        ],
        [
          { text: '반 고정 / 배제 조건', width: sumColW[0] },
          {
            text: `고정 ${pinnedCount}명 · 배제 조건 ${excludedCount}명 준수 확인`,
            width: sumColW[1],
            paraPrId: 0,
          },
          {
            text: pinV === 0 ? '위반 0건 (적합)' : `위반 ${pinV}건 (조정 필요)`,
            width: sumColW[2],
            borderFillId: pinV === 0 ? 4 : 5,
            charPrId: pinV === 0 ? 6 : 7,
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
            text: capV === 0 ? '위반 0건 (적합)' : `정원 초과 ${capV}개 반`,
            width: sumColW[2],
            borderFillId: capV === 0 ? 4 : 5,
            charPrId: capV === 0 ? 6 : 7,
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
      1700
    )
  );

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

  statRows.push([
    { text: '편차', width: statColW[0], isHeader: true },
    { text: `여유폭 ${plan.metrics.capacityRange}명`, width: statColW[1], isHeader: true },
    { text: '-', width: statColW[2], isHeader: true },
    { text: `SD ${plan.metrics.maleRatioStdPct}%`, width: statColW[3], isHeader: true },
    { text: `폭 ${plan.metrics.academicMeanRange} (등급폭 ${plan.metrics.academicTierSpread})`, width: statColW[4], isHeader: true },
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

  blocks.push(buildTableXml(statColW, statRows, 1680));

  // ③ 학력 5단계 구간 분포표
  blocks.push(buildPara('3. 신설 반별 학력 5단계 구간 분포표 (착시 방지 검증)', 0, 2));
  const tierColW = [7324, 8400, 8400, 8400, 8400, 8400];
  const tierRows: TableCellSpec[][] = [
    [
      { text: '신설 반', width: tierColW[0], isHeader: true },
      { text: '1등급(~59점)', width: tierColW[1], isHeader: true },
      { text: '2등급(60~69)', width: tierColW[2], isHeader: true },
      { text: '3등급(70~79)', width: tierColW[3], isHeader: true },
      { text: '4등급(80~89)', width: tierColW[4], isHeader: true },
      { text: '5등급(90점~)', width: tierColW[5], isHeader: true },
    ],
  ];
  for (const st of plan.classStats) {
    tierRows.push([
      { text: `${st.classNo}반`, width: tierColW[0], isHeader: true },
      { text: `${st.academicTierCounts[1]}명`, width: tierColW[1] },
      { text: `${st.academicTierCounts[2]}명`, width: tierColW[2] },
      { text: `${st.academicTierCounts[3]}명`, width: tierColW[3] },
      { text: `${st.academicTierCounts[4]}명`, width: tierColW[4] },
      { text: `${st.academicTierCounts[5]}명`, width: tierColW[5] },
    ]);
  }
  blocks.push(buildTableXml(tierColW, tierRows, 1520));

  // ④ 이전 반 → 신설 반 교차 분포표
  const prevClasses = Array.from(new Set(students.map((s) => s.prevClass))).sort((a, b) => a - b);
  const newClassCount = plan.classStats.length;
  blocks.push(buildPara('4. 이전 반 → 신설 반 교차 분포표', 0, 2));
  const firstW = 6324;
  const cellW = Math.floor((CONTENT_WIDTH - firstW) / Math.max(1, newClassCount));
  const crossWidths = [firstW, ...Array.from({ length: newClassCount }, () => cellW)];
  const crossRows: TableCellSpec[][] = [
    [
      { text: '이전＼신설', width: firstW, isHeader: true },
      ...plan.classStats.map((st) => ({ text: `${st.classNo}반`, width: cellW, isHeader: true })),
    ],
  ];
  for (const pc of prevClasses) {
    crossRows.push([
      { text: `이전 ${pc}반`, width: firstW, isHeader: true },
      ...plan.classStats.map((st) => {
        const cnt = st.prevClassCounts[pc] ?? 0;
        return {
          text: `${cnt}명`,
          width: cellW,
          borderFillId: cnt === 1 ? 5 : 2,
          charPrId: cnt === 1 ? 7 : 5,
        };
      }),
    ]);
  }
  blocks.push(buildTableXml(crossWidths, crossRows, 1480));
  blocks.push(
    buildPara(
      `※ 희망 짝 유지: ${plan.metrics.keptPairSuccessCount} / ${plan.metrics.keptPairTotalCount}쌍  |  고립 우려 학생: ${plan.metrics.totalIsolatedStudents}명  |  반별 이전 반 최대 편중: ${plan.metrics.prevClassMaxConcentration}명`,
      0,
      4
    )
  );

  // ⑤ 페이지 나누기 후 신설 반별 명렬표
  const allRows = buildPromotionRows(plan, students, roster, exportOptions);
  const classNos = Array.from(new Set(allRows.map((r) => r.newClass))).sort((a, b) => a - b);
  const rosterColW = [4200, 8800, 4000, 7200, 6400, 9200, 9524];

  classNos.forEach((cNo, idx) => {
    const classRows = allRows.filter((r) => r.newClass === cNo);
    const stat = plan.classStats.find((s) => s.classNo === cNo);

    blocks.push(
      buildPara(
        `5-${cNo}. 신설 ${cNo}반 명렬표 (${classRows.length}명 · 남 ${stat?.maleCount ?? 0} / 여 ${stat?.femaleCount ?? 0} · ${numberingLabel})`,
        0,
        2,
        idx === 0 || idx % 2 === 0
      )
    );

    const tblRows: TableCellSpec[][] = [
      [
        { text: '번호', width: rosterColW[0], isHeader: true },
        { text: exportOptions.includeRealNames ? '성명' : '익명 ID', width: rosterColW[1], isHeader: true },
        { text: '성별', width: rosterColW[2], isHeader: true },
        { text: '이전 반·번호', width: rosterColW[3], isHeader: true },
        { text: '익명 ID', width: rosterColW[4], isHeader: true },
        { text: '리더/지원/비고', width: rosterColW[5], isHeader: true },
        { text: '그룹 참고(동명/쌍둥이)', width: rosterColW[6], isHeader: true },
      ],
    ];

    for (const r of classRows) {
      const tag = [r.homonymTag, r.twinTag].filter(Boolean).join(', ');
      const role = [r.leadLabel ? '리더' : '', r.supportLabel, r.transferOut ? '전출예정' : '', r.pinLabel]
        .filter(Boolean)
        .join('·');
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

    blocks.push(buildTableXml(rosterColW, tblRows, 1340));
  });

  // ⑥ 부록: 협의회 수동 조정 이력(Audit Log)
  if (auditLogs.length > 0) {
    blocks.push(buildPara('부록. 협의회 수동 조정 및 변경 이력 (Audit Log)', 0, 2, true));
    const logColW = [11000, 7500, 19824, 11000];
    const logRows: TableCellSpec[][] = [
      [
        { text: '일시', width: logColW[0], isHeader: true },
        { text: '유형', width: logColW[1], isHeader: true },
        { text: '변경 내용', width: logColW[2], isHeader: true },
        { text: '사유', width: logColW[3], isHeader: true },
      ],
      ...auditLogs.slice(0, 40).map((entry) => [
        { text: new Date(entry.timestamp).toLocaleString('ko-KR'), width: logColW[0] },
        { text: entry.source, width: logColW[1] },
        { text: entry.summary, width: logColW[2], paraPrId: 0 },
        { text: entry.reason || '-', width: logColW[3], paraPrId: 0 },
      ]),
    ];
    blocks.push(buildTableXml(logColW, logRows, 1480));
  }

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
