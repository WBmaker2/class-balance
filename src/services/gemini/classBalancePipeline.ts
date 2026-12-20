import {
  classBalanceSolutionsJsonSchema,
  classBalanceSolutionsSchema,
  gradePolicyJsonSchema,
  gradePolicyParsedSchema,
  type GradePolicyParsed,
} from '../../schemas/balanceSchemas';
import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
  HomonymGroupSummary,
  LocalGradeRoster,
} from '../../types/classBalance';
import { sanitizePolicyText } from '../privacy/gradeAnonymizer';
import { buildVerifiedPlan, checkFeasibility } from '../solver/balanceVerifier';
import { repairAssignmentLocally } from '../solver/localBalanceSolver';
import { runStructuredInteraction } from './geminiClient';

export interface Stage1ParseParams {
  apiKey: string;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  homonymGroups: HomonymGroupSummary[];
  targetClassCount: number;
  naturalPolicyText: string;
}

export async function parseGradePolicyWithGemini(
  params: Stage1ParseParams
): Promise<{ parsed: GradePolicyParsed; sanitizedText: string }> {
  const sanitizedText = sanitizePolicyText(params.naturalPolicyText, params.roster);
  const support2Count = params.students.filter((s) => s.supportTier >= 2).length;
  const highBehaviorCount = params.students.filter((s) => s.behaviorWeight >= 3).length;

  const prompt = `총 학생 수: ${params.students.length}명 / 목표 신설 학급 수: ${params.targetClassCount}개 반 (1반~${params.targetClassCount}반)
로컬 자동 검출 동명이인 그룹 수: ${params.homonymGroups.length}개
지원 대상(supportTier>=2) 인원: ${support2Count}명
집중 생활지도(behaviorWeight>=3) 인원: ${highBehaviorCount}명

아래 학년 부장의 자연어 반 편성 원칙을 구조화 JSON으로 변환해줘.
지원 제약 유형:
- separateHomonyms (동명이인 전원 다른 반 배치)
- separatePairs (쌍둥이·갈등 지정 쌍 다른 반 배치)
- reduceCapForSupport (supportTier >= 2 학생 배치 반 정원 1~2명 감축)
- supportReductionPerStudent (감축 인원, 기본 2명)
- maxSupportTier2PerClass (특수교육대상자 반당 최대 인원, 언급 없으면 null)
- maxHighBehaviorPerClass (집중 생활지도 반당 최대 인원, 언급 없으면 null)
- minPrevClassmates (이전 반 친구 최소 k명 이상 같은 반 유지 목표, 기본 2)
- balanceAcademicTiers (학력 5단계 등급 상/중/하 반별 분포 균등화 여부)
- softWeights (gender, academic, behavior, leader, prevClass, friendKeep 각 0~100)
- parsedSummaryLines (교사 확인용 한국어 요약 문장 배열)

편성 원칙(익명화 완료):
"${sanitizedText}"`;

  const raw = await runStructuredInteraction<unknown>({
    apiKey: params.apiKey,
    input: prompt,
    jsonSchema: gradePolicyJsonSchema,
    thinkingLevel: 'minimal',
    rosterForZeroPiiCheck: params.roster,
  });

  const parsed = gradePolicyParsedSchema.parse(raw);
  return { parsed, sanitizedText };
}

/**
 * Stage 2에 전달할 무식별 학생 벡터 경량화 (실명/로컬 메모/고정사유 100% 배제)
 */
export function buildAnonymizedPayloadVector(
  students: AnonymizedStudent[],
  policy: GradePolicy
) {
  return {
    targetClassCount: policy.targetClassCount,
    anonymizedStudents: students.map((s) => ({
      anonId: s.anonId,
      prevClass: s.prevClass,
      gender: s.gender,
      academicScore: s.academicScore,
      academicTier: s.academicTier,
      behaviorWeight: s.behaviorWeight,
      supportTier: s.supportTier,
      leadFlag: s.leadFlag,
      ...(s.homonymGroupId ? { homonymGroupId: s.homonymGroupId } : {}),
      ...(s.twinGroupId ? { twinGroupId: s.twinGroupId } : {}),
      ...(s.pinnedClass ? { pinnedClass: s.pinnedClass } : {}),
      ...(s.excludedClasses && s.excludedClasses.length > 0
        ? { excludedClasses: s.excludedClasses }
        : {}),
      separateWith: s.separateWith,
      keepWith: s.keepWith,
    })),
    hardConstraints: policy.hardConstraints,
    softWeights: policy.softWeights,
  };
}

export interface Stage2OptimizeParams {
  apiKey: string;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  deepOptimization?: boolean;
  onProgress?: (msg: string) => void;
}

/**
 * Stage 2: Gemini 3.5 Flash-Lite Python Code Execution + Hybrid Auto-Repair
 */
export async function optimizeClassBalanceWithGemini(
  params: Stage2OptimizeParams
): Promise<{
  feasible: boolean;
  conflictReasons: string[];
  suggestions: string[];
  plans: GradeAssignmentPlan[];
}> {
  const feasibility = checkFeasibility(params.students, params.policy);
  if (!feasibility.feasible) {
    return {
      feasible: false,
      conflictReasons: feasibility.reasons,
      suggestions: feasibility.suggestions,
      plans: [],
    };
  }

  params.onProgress?.('익명 벡터 생성 및 Zero-PII 무결성 검사 중...');
  const payload = buildAnonymizedPayloadVector(params.students, params.policy);

  const prompt = `반드시 Python code_execution으로 계층적 초기 배정 + 다중 재시작 지역 탐색(Simulated Annealing / Swap Search) 알고리즘을 실행해,
모든 HARD 제약 위반이 정확히 0건이면서 반별 성비·학력평균 및 academicTier(1~5) 분포·생활지도 가중치 합·리더 수의 분산을 최소화하는 3가지 후보안(balanced, behaviorFirst, friendFirst)을 생성해줘.

[필수 제약 규칙]
1. 모든 학생 anonId를 정확히 1개 반("1"~"${params.policy.targetClassCount}")에 빠짐없이 배정.
2. pinnedClass가 지정된 학생은 반드시 해당 반에 고정 배치.
3. excludedClasses가 지정된 학생은 해당 반들에 절대 배치 금지.
4. reduceCapForSupport가 true이면, supportTier>=2 학생 1명 배치 시 해당 반 유효 정원 = baseCap - (supportTier>=2 인원 × supportReductionPerStudent). 여기서 baseCap = math.ceil((총학생수 + 전체supportTier>=2인원 * supportReductionPerStudent) / 학급수). 모든 반 인원 <= 유효 정원.
5. separateHomonyms가 true이면 동일 homonymGroupId 학생은 모두 다른 반 배치.
6. separatePairs가 true이면 separateWith에 명시된 쌍은 모두 다른 반 배치 (단, twinGroupOverrides에서 KEEP인 쌍둥이 그룹은 같은 반 배치).
7. maxSupportTier2PerClass / maxHighBehaviorPerClass가 null이 아니면 반당 해당 인원 이하로 제한.
8. 실행 코드 내에서 모든 HARD 제약 assert 검사를 직접 통과한 결과만 JSON으로 반환해줘.
9. 만약 수학적 모순으로 해가 불가능하면 feasible: false와 conflictReasons, suggestions를 보고해줘.

입력 데이터(익명 학생 벡터 & 제약):
${JSON.stringify(payload)}`;

  params.onProgress?.(
    params.deepOptimization
      ? 'Gemini Python 심층 다목적 최적화 실행 중 (thinking: high)...'
      : 'Gemini Python 다목적 최적화 실행 중 (thinking: medium)...'
  );

  const raw = await runStructuredInteraction<unknown>({
    apiKey: params.apiKey,
    input: prompt,
    jsonSchema: classBalanceSolutionsJsonSchema,
    thinkingLevel: params.deepOptimization ? 'high' : 'medium',
    enableCodeExecution: true,
    rosterForZeroPiiCheck: params.roster,
  });

  const parsed = classBalanceSolutionsSchema.parse(raw);

  if (!parsed.feasible || parsed.solutions.length === 0) {
    return {
      feasible: false,
      conflictReasons:
        parsed.conflictReasons.length > 0
          ? parsed.conflictReasons
          : ['Gemini가 제약 조건을 모두 만족하는 해를 찾지 못했습니다.'],
      suggestions: parsed.suggestions,
      plans: [],
    };
  }

  params.onProgress?.('balanceVerifier.ts 결정론적 재검산 & Hybrid 자동 수선 중...');

  const verifiedPlans: GradeAssignmentPlan[] = parsed.solutions.map((sol, idx) => {
    const numericAssignments: Record<number, string[]> = {};
    for (let c = 1; c <= params.policy.targetClassCount; c++) {
      const arr = sol.assignments[String(c)] ?? [];
      numericAssignments[c] = arr.map((id) => String(id).trim());
    }

    let plan = buildVerifiedPlan({
      planId: `gemini-${sol.strategyKey}-${idx}`,
      strategyKey: sol.strategyKey,
      strategyLabel: sol.strategyLabel,
      strategyDescription: sol.strategyDescription,
      source: 'GEMINI',
      classAssignments: numericAssignments,
      students: params.students,
      policy: params.policy,
      note: sol.note ?? 'Gemini 3.5 Flash-Lite Python code_execution 산출',
    });

    // Hybrid Auto-Repair: Gemini 결과에 위반이 남아 있으면 로컬 솔버가 즉시 수선
    if (plan.hardViolations.length > 0) {
      const origViolations = plan.hardViolations.length;
      const repaired = repairAssignmentLocally(
        numericAssignments,
        params.students,
        params.policy,
        8000
      );
      const repairedPlan = buildVerifiedPlan({
        planId: `gemini-hybrid-${sol.strategyKey}-${idx}`,
        strategyKey: sol.strategyKey,
        strategyLabel: sol.strategyLabel,
        strategyDescription: sol.strategyDescription,
        source: 'GEMINI_HYBRID',
        classAssignments: repaired,
        students: params.students,
        policy: params.policy,
        note: `Gemini 산출안(위반 ${origViolations}건) → 로컬 검증기 자동 수선 완료`,
      });
      if (repairedPlan.hardViolations.length <= plan.hardViolations.length) {
        plan = repairedPlan;
      }
    }

    return plan;
  });

  return {
    feasible: true,
    conflictReasons: [],
    suggestions: [],
    plans: verifiedPlans,
  };
}
