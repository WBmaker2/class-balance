import type {
  AnonymizedStudent,
  ExportOptions,
  GradeAssignmentPlan,
  LocalGradeRoster,
} from '../../types/classBalance';

export interface PromotionCsvRow {
  newClass: number;
  tempNo: number;
  anonId: string;
  name: string;
  genderLabel: '남' | '여';
  prevClass: number;
  prevNo: number;
  prevClassNoLabel: string;
  homonymTag: string;
  twinTag: string;
  supportLabel: string;
  leadLabel: string;
  transferOut: boolean;
  pinLabel: string;
}

/**
 * Excel 수식 인젝션 방어: 위험 접두 문자(=, +, -, @, \t, \r)로 시작하면 작은따옴표(') 접두 추가
 */
export function sanitizeCsvFormulaCell(value: string | number): string {
  const s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function escapeCsvCell(value: string | number): string {
  const safe = sanitizeCsvFormulaCell(value);
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  numberingMode: 'INTEGRATED',
  transferOutLast: true,
  includeRealNames: true,
};

/**
 * 확정된 익명 배정 결과를 로컬 LocalGradeRoster와 재결합해
 * 선택한 번호 부여 규칙(통합 가나다순 / 남·여 구분 연번 / 전출 예정자 후순위)으로 정렬
 */
export function buildPromotionRows(
  plan: GradeAssignmentPlan,
  students: AnonymizedStudent[],
  roster: LocalGradeRoster,
  optionsOrIncludeRealNames: boolean | Partial<ExportOptions> = true
): PromotionCsvRow[] {
  const opts: ExportOptions =
    typeof optionsOrIncludeRealNames === 'boolean'
      ? { ...DEFAULT_EXPORT_OPTIONS, includeRealNames: optionsOrIncludeRealNames }
      : { ...DEFAULT_EXPORT_OPTIONS, ...optionsOrIncludeRealNames };

  const studentMap = new Map(students.map((s) => [s.anonId, s]));
  const classNos = Object.keys(plan.classAssignments)
    .map(Number)
    .sort((a, b) => a - b);

  const rows: PromotionCsvRow[] = [];

  for (const c of classNos) {
    const ids = [...(plan.classAssignments[c] ?? [])];
    ids.sort((aId, bId) => {
      const sA = studentMap.get(aId);
      const sB = studentMap.get(bId);

      // 1) 전출 예정자 후순위 옵션
      if (opts.transferOutLast) {
        const tA = sA?.transferOut ? 1 : 0;
        const tB = sB?.transferOut ? 1 : 0;
        if (tA !== tB) return tA - tB;
      }

      // 2) 남·여 분리 연번 옵션 (남학생 먼저, 여학생 다음)
      if (opts.numberingMode === 'GENDER_SPLIT') {
        const gA = sA?.gender === 'F' ? 1 : 0;
        const gB = sB?.gender === 'F' ? 1 : 0;
        if (gA !== gB) return gA - gB;
      }

      // 3) 가나다순 (실명 결합 시 한글 이름, 익명 시 anonId)
      const aEntry = roster[aId];
      const bEntry = roster[bId];
      if (opts.includeRealNames && aEntry && bEntry) {
        const cmp = aEntry.name.localeCompare(bEntry.name, 'ko');
        if (cmp !== 0) return cmp;
      }
      return aId.localeCompare(bId);
    });

    ids.forEach((anonId, idx) => {
      const s = studentMap.get(anonId);
      const entry = roster[anonId];
      const prevClass = entry?.prevClass ?? s?.prevClass ?? 0;
      const prevNo = entry?.prevNo ?? 0;
      rows.push({
        newClass: c,
        tempNo: idx + 1,
        anonId,
        name: opts.includeRealNames ? entry?.name ?? anonId : anonId,
        genderLabel: s?.gender === 'F' ? '여' : '남',
        prevClass,
        prevNo,
        prevClassNoLabel:
          prevNo > 0 ? `${prevClass}-${String(prevNo).padStart(2, '0')}` : `${prevClass}반`,
        homonymTag: s?.homonymGroupId ?? '',
        twinTag: s?.twinGroupId ?? '',
        supportLabel:
          s?.supportTier === 2
            ? '특수(정원감축)'
            : s?.supportTier === 1
              ? '지원대상'
              : '',
        leadLabel: s?.leadFlag ? 'Y' : '',
        transferOut: Boolean(s?.transferOut),
        pinLabel: s?.pinnedClass ? `${s.pinnedClass}반고정` : '',
      });
    });
  }

  return rows;
}

/**
 * 나이스 진급 작업용 UTF-8 BOM CSV 문자열 생성 (수식 인젝션 방어 포함)
 */
export function generatePromotionCsv(
  plan: GradeAssignmentPlan,
  students: AnonymizedStudent[],
  roster: LocalGradeRoster,
  optionsOrIncludeRealNames: boolean | Partial<ExportOptions> = true
): string {
  const rows = buildPromotionRows(plan, students, roster, optionsOrIncludeRealNames);
  const header = [
    '신설반',
    '가번호',
    '성명',
    '성별',
    '이전반·번호',
    '이전반',
    '이전번호',
    '동명이인그룹',
    '쌍둥이그룹',
    '지원구분',
    '리더',
    '전출예정',
    '고정반',
    '익명ID',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.newClass,
      r.tempNo,
      r.name,
      r.genderLabel,
      r.prevClassNoLabel,
      r.prevClass,
      r.prevNo,
      r.homonymTag,
      r.twinTag,
      r.supportLabel,
      r.leadLabel,
      r.transferOut ? '전출예정' : '',
      r.pinLabel,
      r.anonId,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return `\uFEFF${header}\n${lines.join('\n')}\n`;
}

export function triggerTextDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
