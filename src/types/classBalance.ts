export type Gender = 'M' | 'F';

export type BehaviorWeight = 0 | 1 | 2 | 3;

export type SupportTier = 0 | 1 | 2;

export type SolverMode = 'OFFLINE' | 'GEMINI';

export type PlanStrategyKey = 'balanced' | 'behaviorFirst' | 'friendFirst';

export type ViolationType =
  | 'HOMONYM_SAME_CLASS'
  | 'SEPARATE_PAIR_SAME_CLASS'
  | 'CAPACITY_EXCEEDED'
  | 'MAX_PER_CLASS_EXCEEDED'
  | 'UNASSIGNED_STUDENT'
  | 'DUPLICATE_STUDENT';

export interface AnonymizedStudent {
  /** 익명 식별자 (예: S001 ~ S300) */
  anonId: string;
  /** 이전 반 번호 (1부터 시작) */
  prevClass: number;
  /** 성별 */
  gender: Gender;
  /** 학력 표준화 점수 (0~100) */
  academicScore: number;
  /** 학력 등급 (1~5, 높을수록 상위) */
  academicTier: 1 | 2 | 3 | 4 | 5;
  /** 생활지도 가중치 (0: 일반, 1: 관심, 2: 주의, 3: 집중) */
  behaviorWeight: BehaviorWeight;
  /** 지원 단계 / 정원 감축 기준 (0: 일반, 1: 다문화/기초지원, 2: 특수교육대상자-정원감축) */
  supportTier: SupportTier;
  /** 리더십 플래그 (반장/임원/또래멘토 후보) */
  leadFlag: boolean;
  /** 동명이인 자동 검출 그룹 ID (예: HOMONYM_01) */
  homonymGroupId?: string;
  /** 쌍둥이 그룹 ID (예: TWIN_01) */
  twinGroupId?: string;
  /** 반드시 다른 반으로 분리할 대상 anonId 목록 */
  separateWith: string[];
  /** 가능하면 같은 반으로 유지할 대상 anonId 목록 */
  keepWith: string[];
}

export interface LocalRosterEntry {
  anonId: string;
  name: string;
  prevClass: number;
  prevNo: number;
  /** 로컬 화면 표시용 참고 메모 (API 절대 전송 금지) */
  localNote?: string;
  /** 원본 쌍둥이/갈등 관계 사유 (로컬 표시용) */
  relationTag?: string;
}

export type LocalGradeRoster = Record<string, LocalRosterEntry>;

export interface HomonymGroupSummary {
  groupId: string;
  memberAnonIds: string[];
  /** 로컬 UI 전용 실명 (API 전송 금지) */
  localDisplayName: string;
}

export interface SoftWeights {
  gender: number; // 성비 균형 가중치 (0~100)
  academic: number; // 학력 평균 균형 가중치 (0~100)
  behavior: number; // 생활지도 합계 균형 가중치 (0~100)
  leader: number; // 리더 수 균형 가중치 (0~100)
  prevClass: number; // 이전 반 분산 균형 가중치 (0~100)
  friendKeep: number; // 이전 반 친구 최소 유지 / 희망짝 가중치 (0~100)
}

export interface HardConstraints {
  separateHomonyms: boolean;
  separatePairs: boolean;
  reduceCapForSupport: boolean;
  /** supportTier >= 2 학생 1명 배치 시 반 정원 감축 인원 (기본 2명) */
  supportReductionPerStudent: number;
  /** 반당 지원 대상(supportTier >= 2) 최대 배치 인원 (null이면 자동 균등) */
  maxSupportTier2PerClass: number | null;
  /** 반당 집중 생활지도(behaviorWeight >= 3) 최대 인원 (null이면 자동) */
  maxHighBehaviorPerClass: number | null;
  /** 이전 반 친구 최소 유지 인원 (Soft/목표 지표) */
  minPrevClassmates: number;
}

export interface GradePolicy {
  targetClassCount: number;
  gradeLabel: string;
  schoolName: string;
  academicYear: number;
  naturalPolicyText: string;
  hardConstraints: HardConstraints;
  softWeights: SoftWeights;
  parsedSummaryLines: string[];
}

export interface HardViolation {
  id: string;
  type: ViolationType;
  classNo: number;
  anonIds: string[];
  message: string;
  severity: 'HARD';
}

export interface ClassBalanceStats {
  classNo: number;
  totalCount: number;
  baseCapacity: number;
  effectiveCapacity: number;
  reductionApplied: number;
  maleCount: number;
  femaleCount: number;
  genderRatioMalePct: number;
  academicMean: number;
  academicStd: number;
  behaviorSum: number;
  highBehaviorCount: number;
  supportCount: number;
  supportTier2Count: number;
  leaderCount: number;
  prevClassCounts: Record<number, number>;
  prevClassSpreadStd: number;
  /** 이전 반 친구가 minPrevClassmates 미만인 학생 수 (고립 위험) */
  isolatedStudentCount: number;
  /** keepWith 희망 친구 유지 성공 쌍 수 */
  keptPairCount: number;
  /** 해당 반 학생들의 Hard 위반 건수 */
  violationCount: number;
}

export interface GlobalSpreadMetrics {
  totalStudents: number;
  totalViolations: number;
  capacityRange: number;
  maleRatioStdPct: number;
  academicMeanRange: number;
  academicMeanStd: number;
  behaviorSumRange: number;
  behaviorSumStd: number;
  leaderCountRange: number;
  prevClassMaxConcentration: number;
  totalIsolatedStudents: number;
  keptPairSuccessCount: number;
  keptPairTotalCount: number;
  globalBalanceScore: number; // 0~100
}

export interface GradeAssignmentPlan {
  planId: string;
  strategyKey: PlanStrategyKey;
  strategyLabel: string;
  strategyDescription: string;
  source: 'LOCAL' | 'GEMINI';
  /** 신설 반 번호(stringified "1".."N") -> anonId[] */
  classAssignments: Record<number, string[]>;
  hardViolations: HardViolation[];
  classStats: ClassBalanceStats[];
  metrics: GlobalSpreadMetrics;
  createdAt: string;
  note?: string;
}

export interface GradeBalanceSnapshot {
  id: string;
  title: string;
  savedAt: string;
  policy: GradePolicy;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  homonymGroups: HomonymGroupSummary[];
  plans: GradeAssignmentPlan[];
  activePlanId: string;
}

export interface ImportParseResult {
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  homonymGroups: HomonymGroupSummary[];
  detectedEncoding: 'UTF-8' | 'EUC-KR';
  warnings: string[];
  rawCount: number;
  pairSeparateCount: number;
  twinPairCount: number;
  supportTier2Count: number;
}

export interface FeasibilityCheckResult {
  feasible: boolean;
  reasons: string[];
  suggestions: string[];
}
