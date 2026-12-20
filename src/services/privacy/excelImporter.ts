import type { RawSpreadsheetData } from '../../types/classBalance';
import { decodeCsvBuffer, extractRawCsvSpreadsheet } from './gradeAnonymizer';

/**
 * CSV / XLSX / XLS 파일을 브라우저 로컬에서 읽어 RawSpreadsheetData로 추출
 * - xlsx 라이브러리는 실제 엑셀 파일 업로드 시점에만 동적 import()로 지연 로드합니다.
 */
export async function readSpreadsheetFile(
  file: File,
  preferredSheet?: string
): Promise<RawSpreadsheetData> {
  const lowerName = file.name.toLowerCase();
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');

  if (!isExcel) {
    const buffer = await file.arrayBuffer();
    const { text, encoding } = decodeCsvBuffer(buffer);
    return extractRawCsvSpreadsheet(text, file.name, encoding);
  }

  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    throw new Error('엑셀 파일에 시트가 존재하지 않습니다.');
  }

  const selectedSheet =
    preferredSheet && sheetNames.includes(preferredSheet) ? preferredSheet : sheetNames[0];
  const sheet = workbook.Sheets[selectedSheet];

  const matrix = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  // 상단 빈 행 건너뛰어 헤더 행 자동 탐지
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(10, matrix.length); i++) {
    const nonEmpty = (matrix[i] ?? []).filter((c) => String(c ?? '').trim().length > 0).length;
    if (nonEmpty >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] ?? []).map((h, idx) => {
    const clean = String(h ?? '').trim();
    return clean || `열_${idx + 1}`;
  });

  // 중복 헤더명 방지
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seen.get(h) ?? 0;
    seen.set(h, count + 1);
    return count === 0 ? h : `${h}_${count + 1}`;
  });

  const rows: Record<string, string>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rawRow = matrix[r] ?? [];
    const hasData = rawRow.some((cell) => String(cell ?? '').trim().length > 0);
    if (!hasData) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, cIdx) => {
      obj[h] = String(rawRow[cIdx] ?? '').trim();
    });
    rows.push(obj);
  }

  return {
    fileName: file.name,
    sheetNames,
    selectedSheet,
    headers,
    rows,
    detectedEncoding: 'UTF-8',
    fileType: 'XLSX',
  };
}
