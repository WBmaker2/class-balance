import type {
  AnonymizedStudent,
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
}

/**
 * 확정된 익명 배정 결과를 로컬 LocalGradeRoster와 재결합해
 * 신설 반별 가나다순 정렬 행 목록으로 변환
 */
export function buildPromotionRows(
  plan: GradeAssignmentPlan,
  students: AnonymizedStudent[],
  roster: LocalGradeRoster,
  includeRealNames = true
): PromotionCsvRow[] {
  const studentMap = new Map(students.map((s) => [s.anonId, s]));
  const classNos = Object.keys(plan.classAssignments)
    .map(Number)
    .sort((a, b) => a - b);

  const rows: PromotionCsvRow[] = [];

  for (const c of classNos) {
    const ids = [...(plan.classAssignments[c] ?? [])];
    ids.sort((aId, bId) => {
      const aEntry = roster[aId];
      const bEntry = roster[bId];
      if (includeRealNames && aEntry && bEntry) {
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
        name: includeRealNames ? entry?.name ?? anonId : anonId,
        genderLabel: s?.gender === 'F' ? '여' : '남',
        prevClass,
        prevNo,
        prevClassNoLabel: prevNo > 0 ? `${prevClass}-${String(prevNo).padStart(2, '0')}` : `${prevClass}반`,
        homonymTag: s?.homonymGroupId ?? '',
        twinTag: s?.twinGroupId ?? '',
        supportLabel:
          s?.supportTier === 2
            ? '특수(정원감축)'
            : s?.supportTier === 1
              ? '지원대상'
              : '',
        leadLabel: s?.leadFlag ? 'Y' : '',
      });
    });
  }

  return rows;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * 나이스 진급 작업용 UTF-8 BOM CSV 문자열 생성
 */
export function generatePromotionCsv(
  plan: GradeAssignmentPlan,
  students: AnonymizedStudent[],
  roster: LocalGradeRoster,
  includeRealNames = true
): string {
  const rows = buildPromotionRows(plan, students, roster, includeRealNames);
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
