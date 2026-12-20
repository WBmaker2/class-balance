import { Loader2, Play, Scale, ShieldAlert, Sparkles } from 'lucide-react';
import type {
  GradePolicy,
  HardConstraints,
  SoftWeights,
  SolverMode,
} from '../types/classBalance';

interface PolicyConfigPanelProps {
  policy: GradePolicy;
  solverMode: SolverMode;
  hasApiKey: boolean;
  isParsingPolicy: boolean;
  isSolving: boolean;
  statusMessage: string;
  conflictReasons: string[];
  conflictSuggestions: string[];
  onUpdateMeta: (
    patch: Partial<
      Pick<GradePolicy, 'schoolName' | 'gradeLabel' | 'academicYear' | 'naturalPolicyText' | 'targetClassCount'>
    >
  ) => void;
  onUpdateHard: (patch: Partial<HardConstraints>) => void;
  onUpdateSoft: (patch: Partial<SoftWeights>) => void;
  onParsePolicy: () => Promise<void>;
  onRunOptimization: () => Promise<void>;
  onOpenApiKeyModal: () => void;
}

const WEIGHT_LABELS: Array<{ key: keyof SoftWeights; label: string; hint: string }> = [
  { key: 'gender', label: '성비 균형', hint: '반별 남녀 비율 편차 최소화' },
  { key: 'academic', label: '학력 평균 균형', hint: '반별 학력 평균/표준편차 균등화' },
  { key: 'behavior', label: '생활지도 분산', hint: '생활지도 가중치 합계 균등 배정' },
  { key: 'leader', label: '리더 수 균형', hint: '반장·임원 후보 반별 균등 배치' },
  { key: 'prevClass', label: '이전 반 분산', hint: '특정 이전 반 쏠림 방지' },
  { key: 'friendKeep', label: '친구 유지 강화', hint: '희망 짝 및 이전 반 친구 최소 유지' },
];

export function PolicyConfigPanel({
  policy,
  solverMode,
  hasApiKey,
  isParsingPolicy,
  isSolving,
  statusMessage,
  conflictReasons,
  conflictSuggestions,
  onUpdateMeta,
  onUpdateHard,
  onUpdateSoft,
  onParsePolicy,
  onRunOptimization,
  onOpenApiKeyModal,
}: PolicyConfigPanelProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* 좌측: 기본 설정 & 자연어 원칙 파싱 */}
      <div className="lg:col-span-6 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            기본 학급 설정 및 결재 문서 메타정보
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">학년도</span>
              <input
                type="number"
                value={policy.academicYear}
                onChange={(e) =>
                  onUpdateMeta({ academicYear: Number(e.target.value) || 2027 })
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">신설 학년</span>
              <input
                type="text"
                value={policy.gradeLabel}
                onChange={(e) => onUpdateMeta({ gradeLabel: e.target.value })}
                placeholder="예: 6학년"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">목표 학급 수</span>
              <input
                type="number"
                min={2}
                max={20}
                value={policy.targetClassCount}
                onChange={(e) =>
                  onUpdateMeta({
                    targetClassCount: Math.max(2, Math.min(20, Number(e.target.value) || 2)),
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-indigo-700 tabular-nums focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">학교명(선택)</span>
              <input
                type="text"
                value={policy.schoolName}
                onChange={(e) => onUpdateMeta({ schoolName: e.target.value })}
                placeholder="○○초등학교"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-800">
                자연어 반 편성 원칙 입력 (Stage 1 파싱)
              </label>
              <span className="text-[11px] text-slate-400">
                실명 입력 시 전송 전 자동 익명화
              </span>
            </div>
            <textarea
              rows={4}
              value={policy.naturalPolicyText}
              onChange={(e) => onUpdateMeta({ naturalPolicyText: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              placeholder="예: 특수교육대상자 배치 반은 2명 감축, 동명이인·쌍둥이 분리, 이전반 친구 최소 2명 유지"
            />
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void onParsePolicy()}
                disabled={isParsingPolicy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {isParsingPolicy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {solverMode === 'GEMINI' && hasApiKey
                  ? 'Gemini Stage 1 원칙 JSON 변환'
                  : '오프라인 키워드 원칙 추출'}
              </button>
              {solverMode === 'GEMINI' && !hasApiKey && (
                <button
                  type="button"
                  onClick={onOpenApiKeyModal}
                  className="text-[11px] font-medium text-indigo-600 underline hover:text-indigo-800"
                >
                  API 키 설정하기
                </button>
              )}
            </div>
          </div>

          {policy.parsedSummaryLines.length > 0 && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                적용 중인 제약 원칙 요약
              </div>
              <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                {policy.parsedSummaryLines.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* 우측: Hard 제약 & Soft 가중치 슬라이더 */}
      <div className="lg:col-span-6 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Hard 제약 조건 (위반 0건 필수)
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={policy.hardConstraints.separateHomonyms}
                onChange={(e) => onUpdateHard({ separateHomonyms: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <div>
                <div className="font-semibold text-slate-800">동명이인 전원 분리</div>
                <div className="text-[11px] text-slate-500">HOMONYM_xx 다른 반 배치</div>
              </div>
            </label>

            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={policy.hardConstraints.separatePairs}
                onChange={(e) => onUpdateHard({ separatePairs: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <div>
                <div className="font-semibold text-slate-800">쌍둥이·갈등 쌍 분리</div>
                <div className="text-[11px] text-slate-500">지정 페어 다른 반 배치</div>
              </div>
            </label>

            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={policy.hardConstraints.reduceCapForSupport}
                onChange={(e) => onUpdateHard({ reduceCapForSupport: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <div>
                <div className="font-semibold text-slate-800">특수교육 반 정원 감축</div>
                <div className="text-[11px] text-slate-500">지원 2단계 배치 반 적용</div>
              </div>
            </label>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs">
              <span className="font-medium text-slate-700">1인당 감축 인원</span>
              <input
                type="number"
                min={0}
                max={4}
                disabled={!policy.hardConstraints.reduceCapForSupport}
                value={policy.hardConstraints.supportReductionPerStudent}
                onChange={(e) =>
                  onUpdateHard({
                    supportReductionPerStudent: Math.max(0, Math.min(4, Number(e.target.value) || 0)),
                  })
                }
                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center font-semibold tabular-nums disabled:opacity-40"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs">
              <span className="font-medium text-slate-700">반당 특수교육 최대</span>
              <input
                type="number"
                min={1}
                max={10}
                placeholder="자동"
                value={policy.hardConstraints.maxSupportTier2PerClass ?? ''}
                onChange={(e) =>
                  onUpdateHard({
                    maxSupportTier2PerClass: e.target.value ? Math.max(1, Number(e.target.value)) : null,
                  })
                }
                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center font-semibold tabular-nums"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs">
              <span className="font-medium text-slate-700">이전 반 친구 최소(목표)</span>
              <input
                type="number"
                min={0}
                max={5}
                value={policy.hardConstraints.minPrevClassmates}
                onChange={(e) =>
                  onUpdateHard({
                    minPrevClassmates: Math.max(0, Math.min(5, Number(e.target.value) || 0)),
                  })
                }
                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center font-semibold tabular-nums"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <h4 className="text-xs font-semibold text-slate-800 mb-3">
              Soft 다목적 균형 가중치 (0 ~ 100)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
              {WEIGHT_LABELS.map(({ key, label, hint }) => (
                <div key={key}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{label}</span>
                    <span className="font-mono font-semibold text-indigo-700 tabular-nums">
                      {policy.softWeights[key]}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={policy.softWeights[key]}
                    onChange={(e) => onUpdateSoft({ [key]: Number(e.target.value) })}
                    className="cb-slider mt-1 w-full h-1.5 cursor-pointer"
                  />
                  <div className="text-[10px] text-slate-400">{hint}</div>
                </div>
              ))}
            </div>
          </div>

          {conflictReasons.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
              <div className="font-semibold flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 text-rose-600" />
                수학적 제약 충돌 진단 (해 불가)
              </div>
              <ul className="list-disc pl-4 mt-1.5 space-y-1">
                {conflictReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
              {conflictSuggestions.length > 0 && (
                <div className="mt-2 pt-2 border-t border-rose-200 text-rose-800">
                  <strong>권장 조정:</strong> {conflictSuggestions.join(' / ')}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => void onRunOptimization()}
            disabled={isSolving}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 transition disabled:opacity-60"
          >
            {isSolving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {statusMessage || '최적화 실행 중...'}
              </>
            ) : (
              <>
                <Scale className="h-4 w-4" />
                균형 반 편성 실행 (후보안 A/B/C 생성)
                <Play className="h-3.5 w-3.5 fill-current" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
