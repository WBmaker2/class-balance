import type { RawSpreadsheetData } from '../../types/classBalance';
import { readSpreadsheetFile } from './excelImporter';

export interface MergeFileItem {
  id: string;
  fileName: string;
  sheetName: string;
  sheetNames: string[];
  inferredPrevClass: number;
  enabled: boolean;
  headers: string[];
  rows: Record<string, string>[];
  detectedEncoding: 'UTF-8' | 'EUC-KR';
  file?: File;
}

export interface MergeReport {
  merged: RawSpreadsheetData;
  fileCount: number;
  totalRows: number;
  missingClasses: number[];
  warnings: string[];
}

/**
 * 파일명 또는 시트명에서 반 번호 자동 추론
 * 예: "5학년3반_기초자료.xlsx" -> 3, "5-2반.csv" -> 2, "class_4.xlsx" -> 4
 */
export function inferPrevClassFromName(fileName: string, sheetName = ''): number {
  const candidates = [fileName.replace(/\.[^.]+$/, ''), sheetName];
  for (const raw of candidates) {
    const classMatch = raw.match(/(\d+)\s*반/);
    if (classMatch) {
      const n = Number(classMatch[1]);
      if (n >= 1 && n <= 30) return n;
    }
    const dashMatch = raw.match(/\d+\s*[-_]\s*(\d+)/);
    if (dashMatch) {
      const n = Number(dashMatch[1]);
      if (n >= 1 && n <= 30) return n;
    }
    const numOnly = raw.match(/class[_\s-]*(\d+)/i);
    if (numOnly) {
      const n = Number(numOnly[1]);
      if (n >= 1 && n <= 30) return n;
    }
  }
  return 1;
}

/**
 * 다중 파일을 브라우저 로컬에서 파싱해 병합 준비 목록으로 변환
 */
export async function loadFilesForMerge(files: File[]): Promise<MergeFileItem[]> {
  const items: MergeFileItem[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const raw = await readSpreadsheetFile(file);
    const inferred = inferPrevClassFromName(file.name, raw.selectedSheet);
    items.push({
      id: `mf-${Date.now()}-${i}`,
      fileName: file.name,
      sheetName: raw.selectedSheet,
      sheetNames: raw.sheetNames,
      inferredPrevClass: inferred || i + 1,
      enabled: true,
      headers: raw.headers,
      rows: raw.rows,
      detectedEncoding: raw.detectedEncoding,
      file,
    });
  }
  return items;
}

/**
 * 활성화된 MergeFileItem들을 단일 RawSpreadsheetData로 통합 병합
 * - '이전반' 컬럼이 없거나 비어 있으면 파일별 inferredPrevClass를 자동 채움
 */
export function mergeSpreadsheetItems(items: MergeFileItem[]): MergeReport {
  const active = items.filter((it) => it.enabled);
  if (active.length === 0) {
    throw new Error('병합할 파일이 최소 1개 이상 선택되어야 합니다.');
  }

  const headerSet = new Set<string>(['이전반']);
  for (const it of active) {
    for (const h of it.headers) headerSet.add(h);
  }
  const mergedHeaders = Array.from(headerSet);

  const mergedRows: Record<string, string>[] = [];
  const usedClasses = new Set<number>();
  const warnings: string[] = [];

  for (const it of active) {
    usedClasses.add(it.inferredPrevClass);
    for (const row of it.rows) {
      const normalized: Record<string, string> = {};
      for (const h of mergedHeaders) {
        normalized[h] = String(row[h] ?? '').trim();
      }
      if (!normalized['이전반']) {
        normalized['이전반'] = String(it.inferredPrevClass);
      }
      mergedRows.push(normalized);
    }
  }

  // 누락된 반 번호 확인 (1 ~ maxClass)
  const maxClass = Math.max(...Array.from(usedClasses), 1);
  const missingClasses: number[] = [];
  for (let c = 1; c <= maxClass; c++) {
    if (!usedClasses.has(c)) missingClasses.push(c);
  }
  if (missingClasses.length > 0) {
    warnings.push(`누락된 이전 반 번호가 있습니다: ${missingClasses.map((c) => `${c}반`).join(', ')}`);
  }

  // 같은 반 번호 중복 파일 경고
  const classFileCounts = new Map<number, number>();
  for (const it of active) {
    classFileCounts.set(it.inferredPrevClass, (classFileCounts.get(it.inferredPrevClass) ?? 0) + 1);
  }
  for (const [c, cnt] of classFileCounts.entries()) {
    if (cnt > 1) {
      warnings.push(`이전 ${c}반으로 지정된 파일이 ${cnt}개입니다. 중복 여부를 확인하세요.`);
    }
  }

  return {
    merged: {
      fileName: `병합_${active.length}개파일_${mergedRows.length}명.xlsx`,
      sheetNames: ['병합결과'],
      selectedSheet: '병합결과',
      headers: mergedHeaders,
      rows: mergedRows,
      detectedEncoding: active.some((a) => a.detectedEncoding === 'EUC-KR') ? 'EUC-KR' : 'UTF-8',
      fileType: active.some((a) => a.fileName.toLowerCase().endsWith('.xls') || a.fileName.toLowerCase().endsWith('.xlsx'))
        ? 'XLSX'
        : 'CSV',
    },
    fileCount: active.length,
    totalRows: mergedRows.length,
    missingClasses,
    warnings,
  };
}
