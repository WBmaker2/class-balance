import type {
  AnonymizedStudent,
  AuditLogEntry,
  ExportOptions,
  GradeAssignmentPlan,
  GradePolicy,
  LocalGradeRoster,
} from '../../types/classBalance';
import { analyzeCrossDimensionalBias } from '../solver/crossBiasAnalyzer';
import { buildPromotionRows, sanitizeCsvFormulaCell } from './promotionCsvExporter';

function safeRow(values: Array<string | number>): Array<string | number> {
  return values.map((v) => (typeof v === 'number' ? v : sanitizeCsvFormulaCell(v)));
}

/**
 * 다중 시트 통합 엑셀(.xlsx) 워크북 생성 (xlsx 라이브러리 동적 import() 지연 로드)
 * 시트 구성:
 *  1) 요약_균형검증 (KPI + Hard 제약 + 2D 교차 편중 진단)
 *  2) 반별통계_5등급 (정원·성비·학력 평균/SD·1~5등급 분포·생활지도·리더)
 *  3) 이전반_교차표 (이전 반 × 신설 반 분포 매트릭스)
 *  4) 전체명렬_나이스용 (선택한 가번호 규칙 반영 전체 명단)
 *  5) 1반 ~ N반 (신설 반별 개별 시트)
 *  6) 수동조정이력 (Audit Log)
 */
export async function buildExcelWorkbookBytes(params: {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  exportOptions: ExportOptions;
  auditLogs?: AuditLogEntry[];
}): Promise<Uint8Array> {
  const { plan, students, roster, policy, exportOptions, auditLogs = [] } = params;
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const crossAlerts = analyzeCrossDimensionalBias(plan, students);
  const allRows = buildPromotionRows(plan, students, roster, exportOptions);
  const prevClasses = Array.from(new Set(students.map((s) => s.prevClass))).sort((a, b) => a - b);

  // 1) 요약_균형검증
  const summaryAoa: Array<Array<string | number>> = [
    safeRow([`${policy.academicYear}학년도 ${policy.gradeLabel} 반 편성 결과 요약`]),
    safeRow(['전략안', plan.strategyLabel]),
    safeRow(['생성방식', plan.source]),
    safeRow(['종합 균형 지수', `${plan.metrics.globalBalanceScore} / 100`]),
    safeRow(['Hard 제약 위반 건수', plan.hardViolations.length]),
    safeRow(['총 학생 수', students.length]),
    safeRow(['목표 신설 학급 수', policy.targetClassCount]),
    safeRow(['남학생 비율 표준편차(%)', plan.metrics.maleRatioStdPct]),
    safeRow(['학력 평균 표준편차', plan.metrics.academicMeanStd]),
    safeRow(['학력 5등급 편차합', plan.metrics.academicTierSpread]),
    safeRow(['생활지도 합 최대폭', plan.metrics.behaviorSumRange]),
    safeRow(['리더 수 최대폭', plan.metrics.leaderCountRange]),
    safeRow(['희망 짝 유지', `${plan.metrics.keptPairSuccessCount} / ${plan.metrics.keptPairTotalCount}`]),
    safeRow(['전전반 중복 쌍 수', plan.metrics.prevPrevOverlapCount ?? 0]),
    [],
    safeRow(['2차원 교차 편중 진단 결과']),
    safeRow(['신설 반', '유형', '심각도', '요약', '상세']),
    ...(crossAlerts.length > 0
      ? crossAlerts.map((a) => safeRow([`${a.classNo}반`, a.dimension, a.severity, a.message, a.detail]))
      : [safeRow(['-', '-', 'OK', '검출된 2차원 교차 편중 없음', '-'])]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryAoa), '요약_균형검증');

  // 2) 반별통계_5등급
  const statAoa: Array<Array<string | number>> = [
    safeRow([
      '신설반', '배정인원', '유효정원', '정원감축', '남', '여', '남학생비(%)',
      '학력평균', '학력SD', '1등급', '2등급', '3등급', '4등급', '5등급',
      '생활지도합', '집중(3)', '지원대상', '특수(2)', '리더', '전출예정', '고립위험', '위반건수',
    ]),
    ...plan.classStats.map((st) =>
      safeRow([
        `${st.classNo}반`, st.totalCount, st.effectiveCapacity, st.reductionApplied,
        st.maleCount, st.femaleCount, st.genderRatioMalePct,
        st.academicMean, st.academicStd,
        st.academicTierCounts[1], st.academicTierCounts[2], st.academicTierCounts[3],
        st.academicTierCounts[4], st.academicTierCounts[5],
        st.behaviorSum, st.highBehaviorCount, st.supportCount, st.supportTier2Count,
        st.leaderCount, st.transferOutCount, st.isolatedStudentCount, st.violationCount,
      ])
    ),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statAoa), '반별통계_5등급');

  // 3) 이전반_교차표
  const crossAoa: Array<Array<string | number>> = [
    safeRow(['이전＼신설', ...plan.classStats.map((st) => `${st.classNo}반`), '합계']),
    ...prevClasses.map((pc) => {
      const counts = plan.classStats.map((st) => st.prevClassCounts[pc] ?? 0);
      return safeRow([`이전 ${pc}반`, ...counts, counts.reduce((a, b) => a + b, 0)]);
    }),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(crossAoa), '이전반_교차표');

  // 4) 전체명렬_나이스용
  const rosterHeader = [
    '신설반', '가번호', '성명', '성별', '이전반·번호', '이전반', '이전번호',
    '동명이인', '쌍둥이', '지원구분', '리더', '전출예정', '고정반', '익명ID',
  ];
  const rosterAoa: Array<Array<string | number>> = [
    safeRow(rosterHeader),
    ...allRows.map((r) =>
      safeRow([
        r.newClass, r.tempNo, r.name, r.genderLabel, r.prevClassNoLabel,
        r.prevClass, r.prevNo, r.homonymTag, r.twinTag, r.supportLabel,
        r.leadLabel, r.transferOut ? '전출예정' : '', r.pinLabel, r.anonId,
      ])
    ),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rosterAoa), '전체명렬_나이스용');

  // 5) 신설 반별 개별 시트
  for (const st of plan.classStats) {
    const clsRows = allRows.filter((r) => r.newClass === st.classNo);
    const clsAoa: Array<Array<string | number>> = [
      safeRow(['가번호', '성명', '성별', '이전반·번호', '지원/리더/전출', '익명ID']),
      ...clsRows.map((r) =>
        safeRow([
          r.tempNo,
          r.name,
          r.genderLabel,
          r.prevClassNoLabel,
          [r.leadLabel ? '리더' : '', r.supportLabel, r.transferOut ? '전출예정' : '', r.pinLabel]
            .filter(Boolean)
            .join('·'),
          r.anonId,
        ])
      ),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(clsAoa), `${st.classNo}반`);
  }

  // 6) 수동조정이력
  const logAoa: Array<Array<string | number>> = [
    safeRow(['일시', '유형', '변경 내용', '사유']),
    ...(auditLogs.length > 0
      ? auditLogs.map((l) =>
          safeRow([new Date(l.timestamp).toLocaleString('ko-KR'), l.source, l.summary, l.reason ?? ''])
        )
      : [safeRow(['-', '-', '수동 조정 이력 없음', '-'])]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logAoa), '수동조정이력');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export async function downloadExcelWorkbook(params: {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  exportOptions: ExportOptions;
  auditLogs?: AuditLogEntry[];
}): Promise<string> {
  const bytes = await buildExcelWorkbookBytes(params);
  const safeGrade = params.policy.gradeLabel.replace(/\s+/g, '');
  const filename = `${params.policy.academicYear}_${safeGrade}_반편성통합워크북_${params.plan.strategyKey}.xlsx`;
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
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
