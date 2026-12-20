import { describe, expect, it } from 'vitest';
import {
  anonymizeStudentRows,
  assertZeroPiiPayload,
  parseGradeCsvText,
  sanitizePolicyText,
  type RawStudentRow,
} from '../services/privacy/gradeAnonymizer';
import { buildAnonymizedPayloadVector } from '../services/gemini/classBalancePipeline';
import type { GradePolicy } from '../types/classBalance';

function make240With4HomonymPairs(): RawStudentRow[] {
  const rows: RawStudentRow[] = [];
  for (let i = 0; i < 240; i++) {
    const prevClass = Math.floor(i / 30) + 1;
    const prevNo = (i % 30) + 1;
    rows.push({
      prevClass,
      prevNo,
      name: `학생${String(i + 1).padStart(3, '0')}호`,
      gender: i % 2 === 0 ? 'M' : 'F',
      academicScore: 60 + (i % 35),
      behaviorWeight: (i % 4 === 0 ? 1 : 0) as 0 | 1 | 2 | 3,
      supportTier: 0,
      leadFlag: prevNo === 1,
      twinGroupRaw: '',
      separateRaw: [],
      keepRaw: [],
      localNote: `민감메모_${i + 1}`,
    });
  }

  // 동명이인 4쌍 투입
  rows[0].name = '김민준';
  rows[45].name = '김민준';
  rows[10].name = '이서연';
  rows[120].name = '이서연';
  rows[33].name = '박도윤';
  rows[188].name = '박도윤';
  rows[77].name = '최지우';
  rows[230].name = '최지우';

  return rows;
}

describe('gradeAnonymizer', () => {
  it('240명 모의 명단에서 동명이인 4쌍을 100% 검출하고 API 페이로드에 실명이 0건임을 단언한다', () => {
    const result = anonymizeStudentRows(make240With4HomonymPairs());
    expect(result.students).toHaveLength(240);
    expect(result.homonymGroups).toHaveLength(4);

    const detectedNames = result.homonymGroups.map((g) => g.localDisplayName).sort();
    expect(detectedNames).toEqual(['김민준', '박도윤', '이서연', '최지우']);

    // 모든 동명이인 그룹 멤버에 groupId가 부여되어야 함
    for (const grp of result.homonymGroups) {
      expect(grp.memberAnonIds).toHaveLength(2);
      for (const id of grp.memberAnonIds) {
        const s = result.students.find((st) => st.anonId === id);
        expect(s?.homonymGroupId).toBe(grp.groupId);
      }
    }

    const dummyPolicy: GradePolicy = {
      targetClassCount: 8,
      gradeLabel: '6학년',
      schoolName: '',
      academicYear: 2027,
      naturalPolicyText: '',
      hardConstraints: {
        separateHomonyms: true,
        separatePairs: true,
        reduceCapForSupport: true,
        supportReductionPerStudent: 2,
        maxSupportTier2PerClass: 1,
        maxHighBehaviorPerClass: null,
        minPrevClassmates: 2,
      },
      softWeights: { gender: 80, academic: 80, behavior: 80, leader: 80, prevClass: 50, friendKeep: 50 },
      parsedSummaryLines: [],
    };

    const payloadJson = JSON.stringify(buildAnonymizedPayloadVector(result.students, dummyPolicy));
    const check = assertZeroPiiPayload(payloadJson, result.roster);
    expect(check.safe).toBe(true);
    expect(check.leakedTokens).toEqual([]);
    expect(payloadJson).not.toContain('민감메모');
    expect(payloadJson).toContain('HOMONYM_01');
  });

  it('CSV 텍스트에서 쌍둥이 그룹과 반-번호 분리 참조를 정확히 해석한다', () => {
    const csv = `\uFEFF이전반,번호,성명,성별,학력,생활지도,지원,리더,쌍둥이,분리대상,희망짝,비고
1,1,정하나,여,90,0,0,Y,T1,,1-3,쌍둥이언니
2,1,정두리,여,88,0,0,,T1,,,쌍둥이동생
1,3,한서진,여,82,2,0,,,1-4,,
1,4,오준호,남,65,3,2,,,,기초지원필요`;

    const parsed = parseGradeCsvText(csv);
    expect(parsed.students).toHaveLength(4);
    expect(parsed.twinPairCount).toBe(1);

    const s1 = parsed.students[0];
    const s2 = parsed.students[1];
    expect(s1.twinGroupId).toBe(s2.twinGroupId);
    expect(s1.separateWith).toContain(s2.anonId);

    const s3 = parsed.students[2];
    const s4 = parsed.students[3];
    expect(s3.separateWith).toContain(s4.anonId);
    expect(s4.separateWith).toContain(s3.anonId);
    expect(s1.keepWith).toContain(s3.anonId);
  });

  it('자연어 원칙 내 실명과 주민등록번호를 전송 전에 마스킹한다', () => {
    const result = anonymizeStudentRows([
      { prevClass: 1, prevNo: 1, name: '홍길동', gender: 'M', academicScore: 80, behaviorWeight: 1, supportTier: 0, leadFlag: false, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
      { prevClass: 1, prevNo: 2, name: '성춘향', gender: 'F', academicScore: 85, behaviorWeight: 0, supportTier: 0, leadFlag: true, twinGroupRaw: '', separateRaw: [], keepRaw: [], localNote: '' },
    ]);

    const sanitized = sanitizePolicyText('홍길동과 성춘향(010101-1234567)은 반드시 분리해주세요.', result.roster);
    expect(sanitized).not.toContain('홍길동');
    expect(sanitized).not.toContain('성춘향');
    expect(sanitized).not.toContain('010101-1234567');
    expect(sanitized).toContain('S001');
    expect(sanitized).toContain('S002');
    expect(assertZeroPiiPayload(sanitized, result.roster).safe).toBe(true);
  });
});
