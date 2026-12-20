import Papa from 'papaparse';
import type {
  AnonymizedStudent,
  BehaviorWeight,
  Gender,
  HomonymGroupSummary,
  ImportParseResult,
  LocalGradeRoster,
  SupportTier,
} from '../../types/classBalance';

const HEADER_ALIASES: Record<string, string[]> = {
  prevClass: ['이전반', '기존반', '현재반', '반', '학급', 'prevclass', 'prev_class', 'class'],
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
  localNote: ['비고', '메모', '특이사항', '참고', 'note', 'memo'],
};

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_()[\]]+/g, '');
}

function resolveField(header: string): string | null {
  const norm = normalizeHeaderKey(header);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.some((alias) => normalizeHeaderKey(alias) === norm)) {
      return field;
    }
  }
  return null;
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
  return ['1', 'y', 'yes', 'true', 'o', '리더', '임원', '반장', '부반장', '가능', '예', '있음', '✓'].some(
    (token) => v === token || v.includes('리더') || v.includes('임원') || v.includes('반장')
  );
}

function scoreToTier(score: number): 1 | 2 | 3 | 4 | 5 {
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
    // 1~5 등급제로 입력된 경우 점수로 환산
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

  // 1) 이름별 카운트 (동명이인 검출)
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
    });

    pendingSeparate.set(anonId, row.separateRaw);
    pendingKeep.set(anonId, row.keepRaw);
  });

  const studentById = new Map<string, AnonymizedStudent>();
  for (const s of students) studentById.set(s.anonId, s);

  // 2) 동명이인 그룹 생성 (2명 이상인 이름만)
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

  // 3) 쌍둥이 그룹 부여 & 상호 분리 페어 등록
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

  // 4) 참조 해석 헬퍼 (S001 / "1-5" / "1-05" / 유일한 실명)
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

  // 분리 페어(양방향) 적용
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

  // 희망짝(양방향) 적용 — 분리 대상과 충돌하면 경고 후 제외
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

  // 통계 집계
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
 * CSV 텍스트를 파싱하여 익명화된 학년 데이터셋으로 변환
 */
export function parseGradeCsvText(
  csvText: string,
  detectedEncoding: 'UTF-8' | 'EUC-KR' = 'UTF-8'
): ImportParseResult {
  const parsed = Papa.parse<Record<string, string>>(csvText.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error(`CSV 파싱 오류: ${parsed.errors[0].message}`);
  }

  const headerMap = new Map<string, string>();
  const fields = parsed.meta.fields ?? [];
  for (const field of fields) {
    const resolved = resolveField(field);
    if (resolved && !headerMap.has(resolved)) {
      headerMap.set(resolved, field);
    }
  }

  if (!headerMap.has('name') && !headerMap.has('prevNo')) {
    throw new Error(
      'CSV 헤더에서 [성명] 또는 [번호] 컬럼을 찾지 못했습니다. (지원: 이전반, 번호, 성명, 성별, 학력, 생활지도, 지원, 리더, 쌍둥이, 분리대상, 희망짝)'
    );
  }

  const getCell = (row: Record<string, string>, canonical: string): string => {
    const actualHeader = headerMap.get(canonical);
    return actualHeader ? String(row[actualHeader] ?? '').trim() : '';
  };

  const rows: RawStudentRow[] = parsed.data
    .map((row, idx) => {
      const name = getCell(row, 'name');
      const prevClassRaw = getCell(row, 'prevClass');
      const prevNoRaw = getCell(row, 'prevNo');
      if (!name && !prevNoRaw) return null;

      return {
        prevClass: Number(prevClassRaw.replace(/[^0-9]/g, '')) || 1,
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
      } satisfies RawStudentRow;
    })
    .filter((r): r is RawStudentRow => r !== null);

  if (rows.length < 2) {
    throw new Error('최소 2명 이상의 학생 데이터가 필요합니다.');
  }

  return anonymizeStudentRows(rows, detectedEncoding);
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
  // 주민등록번호 마스킹
  sanitized = sanitized.replace(/\d{6}-\d{7}/g, '[MASKED_ID]');
  // 전화번호 마스킹
  sanitized = sanitized.replace(/01[016789]-?\d{3,4}-?\d{4}/g, '[MASKED_PHONE]');

  // 긴 이름부터 치환 (부분 문자열 오매칭 방지)
  const entries = Object.values(roster)
    .filter((e) => e.name.length >= 2)
    .sort((a, b) => b.name.length - a.name.length);

  // 동명이인이 아닌 유일한 이름만 anonId로 매핑, 동명이인은 [동명이인]으로 치환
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
 * - 페이로드 문자열 안에 실명이 단 1건이라도 포함되어 있으면 즉시 차단 신호 반환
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

  // 주민등록번호 패턴 검출
  const rrnMatches = payloadText.match(/\d{6}-\d{7}/g);
  if (rrnMatches) {
    for (const m of rrnMatches) leakedTokens.add(m);
  }

  return {
    safe: leakedTokens.size === 0,
    leakedTokens: Array.from(leakedTokens),
  };
}
