import Papa from 'papaparse';
import type {
  AnonymizedStudent,
  BehaviorWeight,
  CanonicalColumnField,
  ColumnMapping,
  Gender,
  HomonymGroupSummary,
  ImportParseResult,
  LocalGradeRoster,
  RawSpreadsheetData,
  SupportTier,
} from '../../types/classBalance';

export const HEADER_ALIASES: Record<CanonicalColumnField, string[]> = {
  prevClass: ['이전반', '기존반', '현재반', '반', '학급', 'prevclass', 'prev_class', 'class'],
  prevPrevClass: ['전전반', '작년반', '전학년반', '2년전반', 'prevprevclass', 'prev_prev_class', 'lastyearclass'],
  prevNo: ['번호', '이전번호', '학번', '출석번호', 'prevno', 'prev_no', 'no', 'number'],
  name: ['성명', '이름', '학생명', 'name', 'student_name'],
  gender: ['성별', '남여', 'gender', 'sex'],
  academicScore: ['학력', '학력점수', '성적', '점수', '기초학력', 'academic', 'academicscore', 'academic_score', 'score'],
  behaviorWeight: ['생활지도', '생활지도가중치', '생활지도점수', '행동', '주의', 'behavior', 'behaviorweight', 'behavior_weight'],
  supportTier: ['지원', '지원단계', '특수교육', '특수', '정원감축', '다문화지원', 'support', 'supporttier', 'support_tier'],
  leadFlag: ['리더', '리더십', '임원', '반장', 'lead', 'leadflag', 'lead_flag', 'leader'],
  twinGroup: ['쌍둥이', '쌍둥이그룹', 'twin', 'twingroup', 'twin_group'],
  separateWith: ['분리', '분리대상', '갈등', '분리학생', 'separate', 'separatewith', 'separate_with'],
  keepWith: ['희망짝', '친한친구', '유지', '동반', 'keep', 'keepwith', 'keep_with', 'friends'],
  pinnedClass: ['고정반', '지정반', '배정반고정', 'pin', 'pinnedclass', 'pinned_class'],
  excludedClasses: ['배제반', '제외반', '불가반', '금지반', 'exclude', 'excludedclasses', 'excluded_classes'],
  transferOut: ['전출', '전출예정', '전학', 'transfer', 'transferout', 'transfer_out'],
  localNote: ['비고', '메모', '특이사항', '참고', 'note', 'memo'],
};

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_()[\]·/]+/g, '');
}

function resolveField(header: string): CanonicalColumnField | null {
  const norm = normalizeHeaderKey(header);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as Array<[CanonicalColumnField, string[]]>) {
    if (aliases.some((alias) => normalizeHeaderKey(alias) === norm)) {
      return field;
    }
  }
  return null;
}

/**
 * 헤더 배열에서 자동 컬럼 매핑 추론
 */
export function autoDetectColumnMapping(
  headers: string[],
  savedPreset?: ColumnMapping
): ColumnMapping {
  const mapping: ColumnMapping = {};
  const headerSet = new Set(headers);

  // 저장된 프리셋 중 현재 헤더에 정확히 존재하는 항목 우선 복원
  if (savedPreset) {
    for (const [field, colName] of Object.entries(savedPreset) as Array<[CanonicalColumnField, string]>) {
      if (colName && headerSet.has(colName)) {
        mapping[field] = colName;
      }
    }
  }

  for (const header of headers) {
    const resolved = resolveField(header);
    if (resolved && !mapping[resolved]) {
      mapping[resolved] = header;
    }
  }
  return mapping;
}

function parseGender(raw: string): Gender {
  const v = raw.trim().toUpperCase();
  if (v === 'F' || v === 'FEMALE' || v === '여' || v === '여자' || v === '여학생' || v === '2') {
    return 'F';
  }
  return 'M';
}

function parseBehaviorWeight(raw: string): BehaviorWeight {
  const v = raw.trim();
  if (!v) return 0;
  const num = Number(v);
  if (!Number.isNaN(num)) {
    if (num >= 3) return 3;
    if (num >= 2) return 2;
    if (num >= 1) return 1;
    return 0;
  }
  if (v.includes('집중') || v.includes('상') || v.includes('고위험') || v.includes('3')) return 3;
  if (v.includes('주의') || v.includes('중') || v.includes('2')) return 2;
  if (v.includes('관심') || v.includes('하') || v.includes('1')) return 1;
  return 0;
}

function parseSupportTier(raw: string): SupportTier {
  const v = raw.trim();
  if (!v) return 0;
  const num = Number(v);
  if (!Number.isNaN(num)) {
    if (num >= 2) return 2;
    if (num >= 1) return 1;
    return 0;
  }
  if (v.includes('특수') || v.includes('감축') || v.includes('도움반') || v.includes('장애')) return 2;
  if (v.includes('다문화') || v.includes('기초') || v.includes('지원') || v.includes('Y') || v.includes('y')) return 1;
  return 0;
}

function parseBooleanFlag(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  if (!v) return false;
  return ['1', 'y', 'yes', 'true', 'o', '리더', '임원', '반장', '부반장', '가능', '예', '있음', '✓', '전출'].some(
    (token) => v === token || v.includes('리더') || v.includes('임원') || v.includes('반장') || v.includes('전출')
  );
}

export function scoreToTier(score: number): 1 | 2 | 3 | 4 | 5 {
  if (score >= 90) return 5;
  if (score >= 80) return 4;
  if (score >= 70) return 3;
  if (score >= 60) return 2;
  return 1;
}

function parseAcademicScore(raw: string): number {
  const v = raw.trim();
  if (!v) return 75;
  const num = Number(v);
  if (!Number.isNaN(num)) {
    if (num >= 1 && num <= 5 && !v.includes('.')) {
      const tierMap: Record<number, number> = { 1: 50, 2: 65, 3: 75, 4: 85, 5: 95 };
      return tierMap[num] ?? 75;
    }
    return Math.max(0, Math.min(100, Math.round(num * 10) / 10));
  }
  const map: Record<string, number> = {
    상: 92,
    중상: 84,
    중: 75,
    중하: 64,
    하: 52,
    미달: 45,
    a: 93,
    b: 83,
    c: 73,
    d: 63,
    e: 50,
  };
  return map[v.toLowerCase()] ?? 75;
}

function splitRefs(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseClassList(raw: string): number[] {
  if (!raw || !raw.trim()) return [];
  const nums = raw
    .split(/[,;/|\s]+/)
    .map((s) => Number(s.replace(/[^0-9]/g, '')))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 30);
  return Array.from(new Set(nums));
}

export function formatAnonId(index1Based: number): string {
  return `S${String(index1Based).padStart(3, '0')}`;
}

export function normalizeName(rawName: string): string {
  return rawName.replace(/\s+/g, '').trim();
}

/**
 * ArrayBuffer에서 UTF-8 / EUC-KR 자동 감지 디코딩
 */
export function decodeCsvBuffer(buffer: ArrayBuffer): { text: string; encoding: 'UTF-8' | 'EUC-KR' } {
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const utf8Text = utf8Decoder.decode(buffer);
  const replacementCount = (utf8Text.match(/\uFFFD/g) ?? []).length;

  if (replacementCount === 0) {
    return { text: utf8Text.replace(/^\uFEFF/, ''), encoding: 'UTF-8' };
  }

  try {
    const eucKrDecoder = new TextDecoder('euc-kr');
    const eucKrText = eucKrDecoder.decode(buffer);
    return { text: eucKrText.replace(/^\uFEFF/, ''), encoding: 'EUC-KR' };
  } catch {
    return { text: utf8Text.replace(/^\uFFFD/g, '').replace(/^\uFEFF/, ''), encoding: 'UTF-8' };
  }
}

export interface RawStudentRow {
  prevClass: number;
  prevPrevClass?: number;
  prevNo: number;
  name: string;
  gender: Gender;
  academicScore: number;
  behaviorWeight: BehaviorWeight;
  supportTier: SupportTier;
  leadFlag: boolean;
  twinGroupRaw: string;
  separateRaw: string[];
  keepRaw: string[];
  localNote: string;
  pinnedClass?: number;
  excludedClasses?: number[];
  transferOut?: boolean;
}

/**
 * 파싱된 Raw 행 목록을 Zero-PII 익명 학생 벡터 + 로컬 로스터 + 동명이인 그룹으로 변환
 */
export function anonymizeStudentRows(
  rows: RawStudentRow[],
  detectedEncoding: 'UTF-8' | 'EUC-KR' = 'UTF-8'
): ImportParseResult {
  const warnings: string[] = [];
  const roster: LocalGradeRoster = {};
  const students: AnonymizedStudent[] = [];

  const nameToAnonIds = new Map<string, string[]>();
  const classNoToAnonId = new Map<string, string>();
  const twinGroupToAnonIds = new Map<string, string[]>();
  const pendingSeparate = new Map<string, string[]>();
  const pendingKeep = new Map<string, string[]>();

  rows.forEach((row, idx) => {
    const anonId = formatAnonId(idx + 1);
    const cleanName = normalizeName(row.name) || `학생${idx + 1}`;
    const prevClass = row.prevClass > 0 ? Math.floor(row.prevClass) : 1;
    const prevNo = row.prevNo > 0 ? Math.floor(row.prevNo) : idx + 1;

    roster[anonId] = {
      anonId,
      name: cleanName,
      prevClass,
      prevNo,
      localNote: row.localNote || undefined,
      relationTag: row.twinGroupRaw ? `쌍둥이(${row.twinGroupRaw})` : undefined,
    };

    const classNoKey = `${prevClass}-${prevNo}`;
    if (classNoToAnonId.has(classNoKey)) {
      warnings.push(`이전 반·번호 중복 감지: ${classNoKey} (${anonId})`);
    } else {
      classNoToAnonId.set(classNoKey, anonId);
    }

    const nameBucket = nameToAnonIds.get(cleanName) ?? [];
    nameBucket.push(anonId);
    nameToAnonIds.set(cleanName, nameBucket);

    if (row.twinGroupRaw.trim()) {
      const tKey = row.twinGroupRaw.trim();
      const tBucket = twinGroupToAnonIds.get(tKey) ?? [];
      tBucket.push(anonId);
      twinGroupToAnonIds.set(tKey, tBucket);
    }

    const academicScore = Math.max(0, Math.min(100, row.academicScore));
    students.push({
      anonId,
      prevClass,
      gender: row.gender,
      academicScore,
      academicTier: scoreToTier(academicScore),
      behaviorWeight: row.behaviorWeight,
      supportTier: row.supportTier,
      leadFlag: row.leadFlag,
      separateWith: [],
      keepWith: [],
      ...(row.prevPrevClass && row.prevPrevClass >= 1 ? { prevPrevClass: row.prevPrevClass } : {}),
      ...(row.pinnedClass && row.pinnedClass >= 1 ? { pinnedClass: row.pinnedClass } : {}),
      ...(row.excludedClasses && row.excludedClasses.length > 0
        ? { excludedClasses: row.excludedClasses }
        : {}),
      ...(row.transferOut ? { transferOut: true } : {}),
    });

    pendingSeparate.set(anonId, row.separateRaw);
    pendingKeep.set(anonId, row.keepRaw);
  });

  const studentById = new Map<string, AnonymizedStudent>();
  for (const s of students) studentById.set(s.anonId, s);

  // 동명이인 그룹 생성 (2명 이상)
  const homonymGroups: HomonymGroupSummary[] = [];
  let homonymIdx = 1;
  for (const [displayName, ids] of nameToAnonIds.entries()) {
    if (ids.length >= 2) {
      const groupId = `HOMONYM_${String(homonymIdx).padStart(2, '0')}`;
      homonymIdx += 1;
      homonymGroups.push({
        groupId,
        memberAnonIds: [...ids],
        localDisplayName: displayName,
      });
      for (const id of ids) {
        const s = studentById.get(id);
        if (s) s.homonymGroupId = groupId;
      }
    }
  }

  // 쌍둥이 그룹 부여 (기본: separateWith 상호 등록, 정책 오버라이드로 KEEP 전환 가능)
  let twinIdx = 1;
  let twinPairCount = 0;
  for (const [, ids] of twinGroupToAnonIds.entries()) {
    if (ids.length >= 2) {
      const twinGroupId = `TWIN_${String(twinIdx).padStart(2, '0')}`;
      twinIdx += 1;
      for (const id of ids) {
        const s = studentById.get(id);
        if (s) s.twinGroupId = twinGroupId;
      }
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = studentById.get(ids[i]);
          const b = studentById.get(ids[j]);
          if (a && b) {
            if (!a.separateWith.includes(b.anonId)) a.separateWith.push(b.anonId);
            if (!b.separateWith.includes(a.anonId)) b.separateWith.push(a.anonId);
            twinPairCount += 1;
          }
        }
      }
    }
  }

  const resolveRef = (token: string, ownerAnonId: string): string | null => {
    const t = token.trim();
    if (!t) return null;
    if (/^S\d{3,}$/i.test(t)) {
      const upper = t.toUpperCase();
      return studentById.has(upper) && upper !== ownerAnonId ? upper : null;
    }
    const dashMatch = t.match(/^(\d+)\s*[-반]\s*(\d+)/);
    if (dashMatch) {
      const key = `${Number(dashMatch[1])}-${Number(dashMatch[2])}`;
      const hit = classNoToAnonId.get(key);
      return hit && hit !== ownerAnonId ? hit : null;
    }
    const normalized = normalizeName(t);
    const byName = nameToAnonIds.get(normalized);
    if (byName && byName.length === 1 && byName[0] !== ownerAnonId) {
      return byName[0];
    }
    if (byName && byName.length > 1) {
      warnings.push(`참조 이름 '${normalized}'은(는) 동명이인이 있어 자동 매칭을 건너뛰었습니다. (반-번호 표기 권장)`);
    }
    return null;
  };

  for (const [ownerAnonId, refs] of pendingSeparate.entries()) {
    const owner = studentById.get(ownerAnonId);
    if (!owner) continue;
    for (const ref of refs) {
      const targetId = resolveRef(ref, ownerAnonId);
      if (!targetId) {
        if (ref.trim()) warnings.push(`${ownerAnonId}: 분리 대상 '${ref}'을(를) 찾지 못했습니다.`);
        continue;
      }
      const target = studentById.get(targetId);
      if (!target) continue;
      if (!owner.separateWith.includes(targetId)) owner.separateWith.push(targetId);
      if (!target.separateWith.includes(ownerAnonId)) target.separateWith.push(ownerAnonId);
    }
  }

  for (const [ownerAnonId, refs] of pendingKeep.entries()) {
    const owner = studentById.get(ownerAnonId);
    if (!owner) continue;
    for (const ref of refs) {
      const targetId = resolveRef(ref, ownerAnonId);
      if (!targetId) continue;
      if (owner.separateWith.includes(targetId)) {
        warnings.push(`제약 충돌 무시: ${ownerAnonId}와 ${targetId}가 분리·희망짝 양쪽에 지정되어 분리를 우선 적용했습니다.`);
        continue;
      }
      const target = studentById.get(targetId);
      if (!target) continue;
      if (!owner.keepWith.includes(targetId)) owner.keepWith.push(targetId);
      if (!target.keepWith.includes(ownerAnonId)) target.keepWith.push(ownerAnonId);
    }
  }

  const pairSet = new Set<string>();
  let supportTier2Count = 0;
  for (const s of students) {
    if (s.supportTier >= 2) supportTier2Count += 1;
    for (const other of s.separateWith) {
      const key = s.anonId < other ? `${s.anonId}|${other}` : `${other}|${s.anonId}`;
      pairSet.add(key);
    }
  }

  return {
    students,
    roster,
    homonymGroups,
    detectedEncoding,
    warnings,
    rawCount: rows.length,
    pairSeparateCount: pairSet.size,
    twinPairCount,
    supportTier2Count,
  };
}

/**
 * 컬럼 매핑을 적용해 원본 행 배열을 익명 데이터셋으로 변환
 */
export function buildImportResultFromMappedRows(
  rawRows: Record<string, string>[],
  mapping: ColumnMapping,
  detectedEncoding: 'UTF-8' | 'EUC-KR' = 'UTF-8'
): ImportParseResult {
  if (!mapping.name && !mapping.prevNo) {
    throw new Error('[성명] 또는 [번호] 컬럼을 최소 1개 이상 매핑해야 합니다.');
  }

  const getCell = (row: Record<string, string>, canonical: CanonicalColumnField): string => {
    const actualHeader = mapping[canonical];
    return actualHeader ? String(row[actualHeader] ?? '').trim() : '';
  };

  const rows: RawStudentRow[] = rawRows
    .map((row, idx): RawStudentRow | null => {
      const name = getCell(row, 'name');
      const prevClassRaw = getCell(row, 'prevClass');
      const prevNoRaw = getCell(row, 'prevNo');
      if (!name && !prevNoRaw) return null;

      const prevPrevNum = Number(getCell(row, 'prevPrevClass').replace(/[^0-9]/g, ''));
      const pinNum = Number(getCell(row, 'pinnedClass').replace(/[^0-9]/g, ''));
      const excluded = parseClassList(getCell(row, 'excludedClasses'));

      return {
        prevClass: Number(prevClassRaw.replace(/[^0-9]/g, '')) || 1,
        prevPrevClass: prevPrevNum >= 1 ? prevPrevNum : undefined,
        prevNo: Number(prevNoRaw.replace(/[^0-9]/g, '')) || idx + 1,
        name: name || `학생${idx + 1}`,
        gender: parseGender(getCell(row, 'gender')),
        academicScore: parseAcademicScore(getCell(row, 'academicScore')),
        behaviorWeight: parseBehaviorWeight(getCell(row, 'behaviorWeight')),
        supportTier: parseSupportTier(getCell(row, 'supportTier')),
        leadFlag: parseBooleanFlag(getCell(row, 'leadFlag')),
        twinGroupRaw: getCell(row, 'twinGroup'),
        separateRaw: splitRefs(getCell(row, 'separateWith')),
        keepRaw: splitRefs(getCell(row, 'keepWith')),
        localNote: getCell(row, 'localNote'),
        pinnedClass: pinNum >= 1 ? pinNum : undefined,
        excludedClasses: excluded.length > 0 ? excluded : undefined,
        transferOut: parseBooleanFlag(getCell(row, 'transferOut')) || undefined,
      };
    })
    .filter((r): r is RawStudentRow => r !== null);

  if (rows.length < 2) {
    throw new Error('최소 2명 이상의 학생 데이터가 필요합니다.');
  }

  return anonymizeStudentRows(rows, detectedEncoding);
}

/**
 * CSV 텍스트에서 RawSpreadsheetData 추출 (컬럼 매핑 UI용)
 */
export function extractRawCsvSpreadsheet(
  csvText: string,
  fileName: string,
  detectedEncoding: 'UTF-8' | 'EUC-KR' = 'UTF-8'
): RawSpreadsheetData {
  const parsed = Papa.parse<Record<string, string>>(csvText.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error(`CSV 파싱 오류: ${parsed.errors[0].message}`);
  }

  const headers = (parsed.meta.fields ?? []).filter(Boolean);
  return {
    fileName,
    sheetNames: ['CSV'],
    selectedSheet: 'CSV',
    headers,
    rows: parsed.data,
    detectedEncoding,
    fileType: 'CSV',
  };
}

/**
 * CSV 텍스트를 즉시 파싱 (자동 헤더 매핑)
 */
export function parseGradeCsvText(
  csvText: string,
  detectedEncoding: 'UTF-8' | 'EUC-KR' = 'UTF-8'
): ImportParseResult {
  const raw = extractRawCsvSpreadsheet(csvText, 'upload.csv', detectedEncoding);
  const mapping = autoDetectColumnMapping(raw.headers);

  if (!mapping.name && !mapping.prevNo) {
    throw new Error(
      'CSV 헤더에서 [성명] 또는 [번호] 컬럼을 찾지 못했습니다. 컬럼 매핑 창에서 직접 연결해 주세요.'
    );
  }

  return buildImportResultFromMappedRows(raw.rows, mapping, detectedEncoding);
}

/**
 * File 객체(UTF-8 또는 EUC-KR CSV)를 브라우저 로컬에서만 읽어 익명화
 */
export async function parseGradeCsvFile(file: File): Promise<ImportParseResult> {
  const buffer = await file.arrayBuffer();
  const { text, encoding } = decodeCsvBuffer(buffer);
  return parseGradeCsvText(text, encoding);
}

/**
 * 자연어 편성 원칙 텍스트에 실명이나 주민등록번호/전화번호가 섞였을 경우
 * API 전송 전 로컬에서 anonId 및 마스킹 토큰으로 치환
 */
export function sanitizePolicyText(text: string, roster: LocalGradeRoster): string {
  let sanitized = text;
  sanitized = sanitized.replace(/\d{6}-\d{7}/g, '[MASKED_ID]');
  sanitized = sanitized.replace(/01[016789]-?\d{3,4}-?\d{4}/g, '[MASKED_PHONE]');

  const entries = Object.values(roster)
    .filter((e) => e.name.length >= 2)
    .sort((a, b) => b.name.length - a.name.length);

  const nameCounts = new Map<string, number>();
  for (const e of entries) {
    nameCounts.set(e.name, (nameCounts.get(e.name) ?? 0) + 1);
  }

  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.name)) continue;
    seen.add(e.name);
    const replacement = (nameCounts.get(e.name) ?? 0) > 1 ? '[동명이인]' : e.anonId;
    sanitized = sanitized.split(e.name).join(replacement);
  }

  return sanitized;
}

/**
 * API 전송 직전 Zero-PII 단언 검증기
 */
export function assertZeroPiiPayload(
  payloadText: string,
  roster: LocalGradeRoster
): { safe: boolean; leakedTokens: string[] } {
  const leakedTokens = new Set<string>();

  for (const entry of Object.values(roster)) {
    const clean = entry.name.trim();
    if (clean.length >= 2 && payloadText.includes(clean)) {
      leakedTokens.add(clean);
    }
  }

  const rrnMatches = payloadText.match(/\d{6}-\d{7}/g);
  if (rrnMatches) {
    for (const m of rrnMatches) leakedTokens.add(m);
  }

  return {
    safe: leakedTokens.size === 0,
    leakedTokens: Array.from(leakedTokens),
  };
}
