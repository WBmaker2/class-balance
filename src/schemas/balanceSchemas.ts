import { z } from 'zod';

/**
 * Stage 1: 자연어 편성 원칙 → 구조화 제약 JSON Zod 검증 스키마
 */
export const gradePolicyParsedSchema = z.object({
  separateHomonyms: z.boolean().default(true),
  separatePairs: z.boolean().default(true),
  reduceCapForSupport: z.boolean().default(true),
  supportReductionPerStudent: z.number().int().min(0).max(4).default(2),
  maxSupportTier2PerClass: z.number().int().min(1).max(10).nullable().default(null),
  maxHighBehaviorPerClass: z.number().int().min(1).max(15).nullable().default(null),
  minPrevClassmates: z.number().int().min(0).max(5).default(2),
  balanceAcademicTiers: z.boolean().default(true),
  softWeights: z.object({
    gender: z.number().min(0).max(100),
    academic: z.number().min(0).max(100),
    behavior: z.number().min(0).max(100),
    leader: z.number().min(0).max(100),
    prevClass: z.number().min(0).max(100),
    friendKeep: z.number().min(0).max(100),
    prevPrevAvoid: z.number().min(0).max(100).optional(),
  }),
  parsedSummaryLines: z.array(z.string()).default([]),
});

export type GradePolicyParsed = z.infer<typeof gradePolicyParsedSchema>;

/**
 * Stage 1 Interactions API JSON Schema (response_format.schema)
 */
export const gradePolicyJsonSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    separateHomonyms: { type: 'boolean', description: '동명이인 전원 다른 반 분리 여부' },
    separatePairs: { type: 'boolean', description: '쌍둥이·갈등 지정 쌍 다른 반 분리 여부' },
    reduceCapForSupport: {
      type: 'boolean',
      description: '특수교육대상자(supportTier>=2) 배치 반 정원 감축 여부',
    },
    supportReductionPerStudent: {
      type: 'integer',
      description: 'supportTier>=2 학생 1명 배치 시 반 정원 감축 인원 (0~4)',
    },
    maxSupportTier2PerClass: {
      type: ['integer', 'null'],
      description: '반당 특수교육대상자 최대 인원 (제한 없으면 null)',
    },
    maxHighBehaviorPerClass: {
      type: ['integer', 'null'],
      description: '반당 집중 생활지도(behaviorWeight>=3) 학생 최대 인원 (제한 없으면 null)',
    },
    minPrevClassmates: {
      type: 'integer',
      description: '이전 반 친구 최소 k명 이상 같은 반 유지 목표 (0~5)',
    },
    balanceAcademicTiers: {
      type: 'boolean',
      description: '학력 5단계 구간(상/중/하) 반별 분포 균등화 여부',
    },
    softWeights: {
      type: 'object',
      properties: {
        gender: { type: 'number' },
        academic: { type: 'number' },
        behavior: { type: 'number' },
        leader: { type: 'number' },
        prevClass: { type: 'number' },
        friendKeep: { type: 'number' },
      },
      required: ['gender', 'academic', 'behavior', 'leader', 'prevClass', 'friendKeep'],
    },
    parsedSummaryLines: {
      type: 'array',
      items: { type: 'string' },
      description: '교사가 한눈에 확인할 수 있는 추출된 편성 원칙 한국어 요약 문장 목록',
    },
  },
  required: [
    'separateHomonyms',
    'separatePairs',
    'reduceCapForSupport',
    'supportReductionPerStudent',
    'minPrevClassmates',
    'softWeights',
    'parsedSummaryLines',
  ],
};

/**
 * Stage 2: code_execution 다목적 최적화 후보안 3종 Zod 검증 스키마
 */
export const singleSolutionSchema = z.object({
  strategyKey: z.enum(['balanced', 'behaviorFirst', 'friendFirst']),
  strategyLabel: z.string(),
  strategyDescription: z.string().default(''),
  assignments: z.record(z.string(), z.array(z.string())),
  reportedViolations: z.number().int().min(0).optional(),
  note: z.string().optional(),
});

export const classBalanceSolutionsSchema = z.object({
  feasible: z.boolean(),
  conflictReasons: z.array(z.string()).default([]),
  suggestions: z.array(z.string()).default([]),
  solutions: z.array(singleSolutionSchema).default([]),
});

export type ClassBalanceSolutionsResponse = z.infer<typeof classBalanceSolutionsSchema>;

/**
 * Stage 2 Interactions API JSON Schema (response_format.schema)
 */
export const classBalanceSolutionsJsonSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    feasible: { type: 'boolean', description: '모든 Hard 제약을 위반 0건으로 만족하는 해의 존재 여부' },
    conflictReasons: {
      type: 'array',
      items: { type: 'string' },
      description: 'feasible=false인 경우 수학적 모순 및 충돌 제약 설명',
    },
    suggestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'feasible=false인 경우 학급 수·정원·분리 제약 완화 제안',
    },
    solutions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          strategyKey: { type: 'string', enum: ['balanced', 'behaviorFirst', 'friendFirst'] },
          strategyLabel: { type: 'string' },
          strategyDescription: { type: 'string' },
          assignments: {
            type: 'object',
            description: '키: 신설 반 번호 문자열("1", "2", ...), 값: 해당 반 anonId 배열',
            additionalProperties: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          reportedViolations: { type: 'integer' },
          note: { type: 'string' },
        },
        required: ['strategyKey', 'strategyLabel', 'assignments'],
      },
    },
  },
  required: ['feasible', 'conflictReasons', 'suggestions', 'solutions'],
};
