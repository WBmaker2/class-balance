import type { ImportParseResult } from '../types/classBalance';
import { anonymizeStudentRows, type RawStudentRow } from '../services/privacy/gradeAnonymizer';

const LAST_NAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '전', '홍', '유', '고', '문', '양', '손', '배', '백', '허'];
const MALE_FIRST = [
  '민준', '서준', '예준', '도윤', '시우', '주원', '하준', '지호', '지후', '준서',
  '준우', '현우', '도현', '건우', '우진', '선우', '서진', '민재', '현준', '연우',
  '유준', '정우', '승우', '승현', '시윤', '준혁', '은우', '지환', '승민', '지우',
  '수호', '태윤', '민성', '태민', '재원', '진우', '찬우', '성현', '동현', '규민',
];
const FEMALE_FIRST = [
  '서연', '서윤', '지우', '서현', '민서', '하은', '하윤', '윤서', '지민', '채원',
  '지유', '수빈', '소율', '다은', '예은', '수아', '지아', '예린', '지원', '서아',
  '예원', '아린', '유진', '다인', '나은', '채은', '시은', '연서', '하린', '소은',
  '민지', '가은', '예진', '수연', '주아', '유나', '혜원', '세아', '서영', '아윤',
];

/**
 * 210명 · 7개 반 현실적 모의 명단 생성
 * - 동명이인 3쌍 (김민준, 이서연, 박도윤)
 * - 쌍둥이 2쌍 (정지우/정지안, 최하은/최하율)
 * - 갈등 분리 10쌍
 * - 특수교육대상자(supportTier: 2) 3명 (정원 2명 감축 대상)
 * - 희망 짝 14쌍
 */
export function buildSampleGradeRows(): RawStudentRow[] {
  const usedNames = new Set<string>(['김민준', '이서연', '박도윤', '정지우', '정지안', '최하은', '최하율']);
  const rows: RawStudentRow[] = [];

  // 결정론적 의사 난수
  let seed = 20261220;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const nextUniqueName = (gender: 'M' | 'F'): string => {
    const firsts = gender === 'M' ? MALE_FIRST : FEMALE_FIRST;
    for (let tries = 0; tries < 500; tries++) {
      const ln = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)];
      const fn = firsts[Math.floor(rand() * firsts.length)];
      const full = `${ln}${fn}`;
      if (!usedNames.has(full)) {
        usedNames.add(full);
        return full;
      }
    }
    const fallback = `학생${rows.length + 1}`;
    usedNames.add(fallback);
    return fallback;
  };

  const classCount = 7;
  const perClass = 30;

  for (let c = 1; c <= classCount; c++) {
    for (let no = 1; no <= perClass; no++) {
      const gender: 'M' | 'F' = no <= 15 ? 'M' : 'F';
      const acadRaw = Math.round(52 + rand() * 44);
      const academicScore = Math.max(44, Math.min(99, acadRaw));

      // 생활지도 가중치 분포 (반당 3~4명 가중치 >= 1, 반당 0~1명 가중치 3)
      let behaviorWeight: 0 | 1 | 2 | 3 = 0;
      if (no === 3) behaviorWeight = 3;
      else if (no === 10 || no === 22) behaviorWeight = 2;
      else if (no === 7 || no === 18) behaviorWeight = 1;

      const leadFlag = no === 1 || no === 16 || no === 20;

      rows.push({
        prevClass: c,
        prevPrevClass: ((c + no - 1) % classCount) + 1,
        prevNo: no,
        name: nextUniqueName(gender),
        gender,
        academicScore,
        behaviorWeight,
        supportTier: 0,
        leadFlag,
        twinGroupRaw: '',
        separateRaw: [],
        keepRaw: [],
        localNote: '',
      });
    }
  }

  const at = (prevClass: number, prevNo: number) => rows[(prevClass - 1) * perClass + (prevNo - 1)];

  // 1) 동명이인 3쌍
  at(1, 2).name = '김민준';
  at(4, 2).name = '김민준';

  at(2, 17).name = '이서연';
  at(6, 19).name = '이서연';

  at(3, 4).name = '박도윤';
  at(7, 5).name = '박도윤';

  // 2) 쌍둥이 2쌍
  at(1, 8).name = '정지우';
  at(1, 8).twinGroupRaw = 'T1';
  at(1, 8).localNote = '쌍둥이(정지안)';
  at(2, 9).name = '정지안';
  at(2, 9).twinGroupRaw = 'T1';
  at(2, 9).localNote = '쌍둥이(정지우)';

  at(4, 21).name = '최하은';
  at(4, 21).twinGroupRaw = 'T2';
  at(4, 21).localNote = '쌍둥이(최하율)';
  at(5, 21).name = '최하율';
  at(5, 21).twinGroupRaw = 'T2';
  at(5, 21).localNote = '쌍둥이(최하은)';

  // 3) 특수교육대상자 3명 (정원 2명 감축 대상)
  at(1, 12).supportTier = 2;
  at(1, 12).academicScore = 54;
  at(1, 12).behaviorWeight = 1;
  at(1, 12).localNote = '특수교육대상자(정원 2명 감축)';

  at(3, 25).supportTier = 2;
  at(3, 25).academicScore = 58;
  at(3, 25).behaviorWeight = 1;
  at(3, 25).localNote = '특수교육대상자(정원 2명 감축)';

  at(6, 11).supportTier = 2;
  at(6, 11).academicScore = 52;
  at(6, 11).behaviorWeight = 2;
  at(6, 11).localNote = '특수교육대상자(정원 2명 감축)';

  // 다문화/기초학습지원(supportTier: 1) 10명
  const support1Targets: Array<[number, number]> = [
    [1, 24], [2, 6], [2, 26], [3, 13], [4, 14], [4, 28], [5, 11], [5, 27], [6, 24], [7, 17],
  ];
  for (const [c, n] of support1Targets) {
    at(c, n).supportTier = 1;
    at(c, n).localNote = '학습지원/다문화';
  }

  // 4) 갈등 분리 10쌍
  const conflictPairs: Array<[[number, number], [number, number]]> = [
    [[1, 3], [1, 10]],
    [[2, 3], [2, 10]],
    [[3, 3], [4, 3]],
    [[5, 3], [5, 22]],
    [[6, 3], [7, 3]],
    [[1, 22], [3, 22]],
    [[2, 18], [4, 18]],
    [[4, 10], [6, 22]],
    [[5, 7], [7, 10]],
    [[1, 19], [2, 20]],
  ];
  for (const [[c1, n1], [c2, n2]] of conflictPairs) {
    at(c1, n1).separateRaw.push(`${c2}-${n2}`);
    at(c2, n2).separateRaw.push(`${c1}-${n1}`);
  }

  // 5) 희망 짝 14쌍
  const keepPairs: Array<[[number, number], [number, number]]> = [
    [[1, 5], [1, 6]],
    [[1, 27], [1, 28]],
    [[2, 14], [2, 15]],
    [[2, 23], [2, 24]],
    [[3, 8], [3, 9]],
    [[3, 26], [3, 27]],
    [[4, 6], [4, 7]],
    [[4, 24], [4, 25]],
    [[5, 5], [5, 6]],
    [[5, 28], [5, 29]],
    [[6, 14], [6, 15]],
    [[6, 27], [6, 28]],
    [[7, 8], [7, 9]],
    [[7, 25], [7, 26]],
  ];
  for (const [[c1, n1], [c2, n2]] of keepPairs) {
    at(c1, n1).keepRaw.push(`${c2}-${n2}`);
    at(c2, n2).keepRaw.push(`${c1}-${n1}`);
  }

  return rows;
}

export function loadSampleGradeDataset(): ImportParseResult {
  return anonymizeStudentRows(buildSampleGradeRows(), 'UTF-8');
}

export function generateSampleCsvContent(): string {
  const rows = buildSampleGradeRows();
  const header = '이전반,번호,성명,성별,학력,생활지도,지원,리더,쌍둥이,분리대상,희망짝,비고';
  const lines = rows.map((r) =>
    [
      r.prevClass,
      r.prevNo,
      r.name,
      r.gender === 'M' ? '남' : '여',
      r.academicScore,
      r.behaviorWeight,
      r.supportTier,
      r.leadFlag ? 'Y' : '',
      r.twinGroupRaw,
      r.separateRaw.join(';'),
      r.keepRaw.join(';'),
      r.localNote,
    ]
      .map((cell) => {
        const s = String(cell ?? '');
        return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
      })
      .join(',')
  );
  return `\uFEFF${header}\n${lines.join('\n')}`;
}
