import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompare,
  History,
  Info,
  Scale,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { analyzeCrossDimensionalBias } from '../services/solver/crossBiasAnalyzer';
import type { AnonymizedStudent, AuditLogEntry, GradeAssignmentPlan, GradePolicy } from '../types/classBalance';
import { PrevClassHeatmap } from './PrevClassHeatmap';

interface BalanceMetricsDashboardProps {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  policy: GradePolicy;
  auditLogs: AuditLogEntry[];
  hasMultiplePlans: boolean;
  onHighlightViolation?: (anonIds: string[]) => void;
  onAutoRepair?: () => void;
  onOpenPlanDiff?: () => void;
}

type ViewKey = 'academic' | 'tiers' | 'gender' | 'behavior' | 'leader' | 'capacity' | 'table' | 'heatmap' | 'bias' | 'audit';

const VIEW_TABS: Array<{ key: ViewKey; label: string }> = [
  { key: 'academic', label: '학력 평균' },
  { key: 'tiers', label: '학력 5등급' },
  { key: 'gender', label: '성비(%)' },
  { key: 'behavior', label: '생활지도' },
  { key: 'leader', label: '리더' },
  { key: 'capacity', label: '정원' },
  { key: 'heatmap', label: '교차 히트맵' },
  { key: 'bias', label: '2D 교차 진단' },
  { key: 'table', label: '비교표' },
];

const TIER_COLORS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: '#e11d48',
  2: '#f59e0b',
  3: '#94a3b8',
  4: '#3b82f6',
  5: '#4f46e5',
};

export function BalanceMetricsDashboard({
  plan,
  students,
  policy,
  auditLogs,
  hasMultiplePlans,
  onHighlightViolation,
  onAutoRepair,
  onOpenPlanDiff,
}: BalanceMetricsDashboardProps) {
  const [activeView, setActiveView] = useState<ViewKey>('academic');
  const crossAlerts = analyzeCrossDimensionalBias(plan, students);

  const isClean = plan.hardViolations.length === 0;
  const stats = plan.classStats;

  const getBarChartData = () => {
    switch (activeView) {
      case 'academic': {
        const vals = stats.map((s) => s.academicMean);
        const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        const min = Math.floor(Math.min(...vals, avg - 2) - 1);
        const max = Math.ceil(Math.max(...vals, avg + 2) + 1);
        return {
          title: '신설 반별 학력 평균 비교',
          unit: '점',
          avg,
          min,
          max: Math.max(min + 1, max),
          bars: stats.map((s) => ({
            classNo: s.classNo,
            value: s.academicMean,
            display: s.academicMean.toFixed(1),
            sub: `SD ${s.academicStd.toFixed(1)}`,
            color: '#4f46e5',
          })),
        };
      }
      case 'gender': {
        const vals = stats.map((s) => s.genderRatioMalePct);
        const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        return {
          title: '신설 반별 남학생 비율(%) 비교',
          unit: '%',
          avg,
          min: 0,
          max: 100,
          bars: stats.map((s) => ({
            classNo: s.classNo,
            value: s.genderRatioMalePct,
            display: `${s.genderRatioMalePct.toFixed(1)}%`,
            sub: `${s.maleCount}/${s.femaleCount}`,
            color: '#0284c7',
          })),
        };
      }
      case 'behavior': {
        const vals = stats.map((s) => s.behaviorSum);
        const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        const max = Math.max(4, Math.ceil(Math.max(...vals) * 1.25));
        return {
          title: '신설 반별 생활지도 가중치 합계',
          unit: '점',
          avg,
          min: 0,
          max,
          bars: stats.map((s) => ({
            classNo: s.classNo,
            value: s.behaviorSum,
            display: `${s.behaviorSum}`,
            sub: `집중 ${s.highBehaviorCount}`,
            color: '#d97706',
          })),
        };
      }
      case 'leader': {
        const vals = stats.map((s) => s.leaderCount);
        const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        const max = Math.max(3, Math.ceil(Math.max(...vals) * 1.3));
        return {
          title: '신설 반별 리더(임원 후보) 수',
          unit: '명',
          avg,
          min: 0,
          max,
          bars: stats.map((s) => ({
            classNo: s.classNo,
            value: s.leaderCount,
            display: `${s.leaderCount}명`,
            sub: '',
            color: '#059669',
          })),
        };
      }
      default: {
        const vals = stats.map((s) => s.totalCount);
        const max = Math.max(...stats.map((s) => Math.max(s.totalCount, s.effectiveCapacity)), 10) + 2;
        const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        return {
          title: '신설 반별 배정 인원 / 유효 정원 (감축 반영)',
          unit: '명',
          avg,
          min: 0,
          max,
          bars: stats.map((s) => ({
            classNo: s.classNo,
            value: s.totalCount,
            display: `${s.totalCount}/${s.effectiveCapacity}`,
            sub: s.reductionApplied > 0 ? `감축 -${s.reductionApplied}` : '기준정원',
            color: s.totalCount > s.effectiveCapacity ? '#e11d48' : s.reductionApplied > 0 ? '#0d9488' : '#334155',
          })),
        };
      }
    }
  };

  const isSimpleBar =
    activeView === 'academic' ||
    activeView === 'gender' ||
    activeView === 'behavior' ||
    activeView === 'leader' ||
    activeView === 'capacity';
  const chart = isSimpleBar ? getBarChartData() : null;
  const avgPct = chart
    ? Math.max(0, Math.min(100, ((chart.avg - chart.min) / (chart.max - chart.min)) * 100))
    : 50;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {/* KPI 스트립 */}
      <div className="grid grid-cols-2 md:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-slate-100 border-b border-slate-100">
        <div className="p-3.5 flex items-center gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              isClean ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
            }`}
          >
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500">균형 지수</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums leading-tight">
              {plan.metrics.globalBalanceScore}
              <span className="text-xs font-medium text-slate-400"> /100</span>
            </div>
          </div>
        </div>

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Hard 제약 검증</div>
          <div
            className={`mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
              isClean ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
            }`}
          >
            {isClean ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
            위반 {plan.hardViolations.length}건
          </div>
        </div>

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500">성비 편차 (SD)</div>
          <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
            {plan.metrics.maleRatioStdPct.toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-400">반별 남학생 비율</div>
        </div>

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500">학력 평균 · 등급폭</div>
          <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
            ±{plan.metrics.academicMeanStd.toFixed(2)}점
          </div>
          <div className="text-[10px] text-slate-400">
            5등급 편차합 {plan.metrics.academicTierSpread}명
          </div>
        </div>

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500">생활지도 합 편차</div>
          <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
            폭 {plan.metrics.behaviorSumRange}점
          </div>
          <div className="text-[10px] text-slate-400">SD {plan.metrics.behaviorSumStd.toFixed(2)}</div>
        </div>

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500">희망 짝 · 리더 폭</div>
          <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
            {plan.metrics.keptPairSuccessCount}/{plan.metrics.keptPairTotalCount}
            <span className="text-xs font-medium text-slate-400 ml-1">쌍</span>
          </div>
          <div className="text-[10px] text-slate-400">
            리더 폭 {plan.metrics.leaderCountRange}명 · 고립 {plan.metrics.totalIsolatedStudents}명
          </div>
        </div>
      </div>

      {/* 위반 발생 시 즉시 경고 + 원클릭 자동 수선 */}
      {!isClean && (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-800 shrink-0">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              즉시 해결 필요한 위반:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {plan.hardViolations.slice(0, 5).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onHighlightViolation?.(v.anonIds)}
                  className="rounded-lg border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100 transition"
                >
                  {v.message}
                </button>
              ))}
              {plan.hardViolations.length > 5 && (
                <span className="text-[11px] text-rose-700 self-center">
                  외 {plan.hardViolations.length - 5}건
                </span>
              )}
            </div>
          </div>
          {onAutoRepair && (
            <button
              type="button"
              onClick={onAutoRepair}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 shrink-0 shadow-xs"
            >
              <Wrench className="h-3.5 w-3.5" />
              위반 자동 수선
            </button>
          )}
        </div>
      )}

      {/* 차트·히트맵·비교표·감사로그 탭 */}
      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-1">
            {VIEW_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveView(t.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  activeView === t.key
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActiveView('audit')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                activeView === 'audit'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <History className="h-3 w-3" />
              조정 이력 ({auditLogs.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {hasMultiplePlans && onOpenPlanDiff && (
              <button
                type="button"
                onClick={onOpenPlanDiff}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <GitCompare className="h-3.5 w-3.5" />
                후보안 Diff
              </button>
            )}
          </div>
        </div>

        {/* 학력 5단계 스택 바 차트 */}
        {activeView === 'tiers' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-medium text-slate-700">
                신설 반별 학력 5단계 구간 분포 (평균 착시 방지)
              </span>
              <div className="flex items-center gap-2.5 text-[10px]">
                {([5, 4, 3, 2, 1] as const).map((tier) => (
                  <span key={tier} className="inline-flex items-center gap-1">
                    <span
                      style={{ backgroundColor: TIER_COLORS[tier] }}
                      className="inline-block h-2.5 w-2.5 rounded-sm"
                    />
                    {tier}등급
                  </span>
                ))}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-2">
              {stats.map((st) => {
                const total = Math.max(1, st.totalCount);
                return (
                  <div key={st.classNo} className="flex items-center gap-3 text-xs tabular-nums">
                    <span className="w-10 font-bold text-slate-800 shrink-0">{st.classNo}반</span>
                    <div className="flex-1 flex h-6 rounded-lg overflow-hidden bg-slate-200/70">
                      {([5, 4, 3, 2, 1] as const).map((tier) => {
                        const cnt = st.academicTierCounts[tier];
                        if (cnt === 0) return null;
                        const pct = (cnt / total) * 100;
                        return (
                          <div
                            key={tier}
                            style={{ width: `${pct}%`, backgroundColor: TIER_COLORS[tier] }}
                            className="flex items-center justify-center text-[10px] font-bold text-white"
                            title={`${st.classNo}반 ${tier}등급: ${cnt}명 (${pct.toFixed(1)}%)`}
                          >
                            {cnt >= 2 ? cnt : ''}
                          </div>
                        );
                      })}
                    </div>
                    <span className="w-20 text-right text-[11px] text-slate-500 shrink-0">
                      평균 {st.academicMean.toFixed(1)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 이전반 → 신설반 교차 히트맵 */}
        {activeView === 'heatmap' && <PrevClassHeatmap plan={plan} policy={policy} />}

        {/* 2차원 교차 편중 진단 */}
        {activeView === 'bias' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span className="font-semibold text-slate-700">
                2차원 교차 편중 자동 진단 (성별×생활지도 · 성별×상위권 · 리더×집중지도)
              </span>
              <span className="tabular-nums">경보 {crossAlerts.length}건</span>
            </div>
            {crossAlerts.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 py-6 text-center text-xs text-emerald-800 flex items-center justify-center gap-2 font-medium">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                검출된 2차원 교차 편중 리스크가 없습니다. 균형 상태가 매우 우수합니다.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {crossAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`rounded-xl border p-3 text-xs ${
                      alert.severity === 'WARN'
                        ? 'border-amber-300 bg-amber-50/70 text-amber-950'
                        : 'border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{alert.message}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          alert.severity === 'WARN'
                            ? 'bg-amber-200 text-amber-900'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {alert.severity === 'WARN' ? '주의' : '참고'}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] opacity-80">{alert.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 수동 조정 이력 */}
        {activeView === 'audit' && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 max-h-48 overflow-y-auto">
            {auditLogs.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                아직 수동 맞교환·자동 수선 이력이 없습니다. (변경 사항은 결재용 .hwpx 부록에 자동 수록됩니다)
              </div>
            ) : (
              <ul className="divide-y divide-slate-200/70 text-xs">
                {auditLogs.map((entry) => (
                  <li key={entry.id} className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-700">
                        {entry.source}
                      </span>
                      <span className="font-medium text-slate-800">{entry.summary}</span>
                      {entry.reason && (
                        <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] text-indigo-700">
                          사유: {entry.reason}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                      {new Date(entry.timestamp).toLocaleTimeString('ko-KR')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* 전체 비교표 */}
        {activeView === 'table' && (
          <div className="cb-table-wrap">
            <table className="cb-table text-xs tabular-nums">
              <thead>
                <tr className="text-slate-600">
                  <th className="px-3 py-2 text-left font-semibold">신설 반</th>
                  <th className="px-3 py-2 text-center font-semibold">배정/유효정원</th>
                  <th className="px-3 py-2 text-center font-semibold">남 / 여</th>
                  <th className="px-3 py-2 text-center font-semibold">남학생비</th>
                  <th className="px-3 py-2 text-center font-semibold">학력 평균 (SD)</th>
                  <th className="px-3 py-2 text-center font-semibold">생활지도 합 (집중)</th>
                  <th className="px-3 py-2 text-center font-semibold">지원 (특수)</th>
                  <th className="px-3 py-2 text-center font-semibold">리더</th>
                  <th className="px-3 py-2 text-center font-semibold">고립 위험</th>
                  <th className="px-3 py-2 text-center font-semibold">위반</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stats.map((st) => (
                  <tr key={st.classNo} className="hover:bg-slate-50/80">
                    <th className="px-3 py-2 text-left font-semibold text-slate-900">
                      {st.classNo}반
                    </th>
                    <td className="px-3 py-2 text-center">
                      <span className={st.totalCount > st.effectiveCapacity ? 'font-bold text-rose-600' : ''}>
                        {st.totalCount}
                      </span>{' '}
                      / {st.effectiveCapacity}
                      {st.reductionApplied > 0 && (
                        <span className="ml-1 rounded bg-teal-50 px-1 py-0.5 text-[10px] font-semibold text-teal-700">
                          -{st.reductionApplied}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {st.maleCount} / {st.femaleCount}
                    </td>
                    <td className="px-3 py-2 text-center">{st.genderRatioMalePct.toFixed(1)}%</td>
                    <td className="px-3 py-2 text-center font-medium">
                      {st.academicMean.toFixed(2)}{' '}
                      <span className="text-slate-400">({st.academicStd.toFixed(1)})</span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      {st.behaviorSum}점 <span className="text-slate-400">({st.highBehaviorCount})</span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      {st.supportCount}명{' '}
                      {st.supportTier2Count > 0 && (
                        <span className="text-teal-700 font-semibold">(특{st.supportTier2Count})</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">{st.leaderCount}명</td>
                    <td className="px-3 py-2 text-center text-slate-500">{st.isolatedStudentCount}명</td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          st.violationCount === 0
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {st.violationCount}건
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
              <span>※ 고립 위험: 이전 반 친구가 최소 기준({policy.hardConstraints.minPrevClassmates}명) 미만인 학생 수</span>
              <span className="inline-flex items-center gap-1">
                <Info className="h-3 w-3" />
                {plan.strategyDescription}
              </span>
            </div>
          </div>
        )}

        {/* 단순 막대 차트 */}
        {chart && (
          <div className="pt-1">
            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
              <span className="font-medium text-slate-700">{chart.title}</span>
              <span className="tabular-nums">
                평균 기준선: <strong>{chart.avg.toFixed(1)}{chart.unit}</strong>
              </span>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 pt-4 pb-3">
              <div className="pt-1">
                <div className="flex items-end justify-around gap-2 mb-1">
                  {chart.bars.map((bar) => (
                    <div key={bar.classNo} className="flex-1 min-w-0 text-center">
                      <span className="text-[11px] font-bold text-slate-800 tabular-nums whitespace-nowrap">
                        {bar.display}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="relative h-24 flex items-end justify-around gap-2">
                  <div
                    style={{ bottom: `${avgPct}%` }}
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-500/70 z-20"
                  />
                  {chart.bars.map((bar) => {
                    const pct = Math.max(
                      8,
                      Math.min(100, ((bar.value - chart.min) / (chart.max - chart.min)) * 100)
                    );
                    return (
                      <div
                        key={bar.classNo}
                        className="relative z-10 flex flex-col items-center flex-1 min-w-0 h-full justify-end"
                      >
                        <div className="w-full max-w-[46px] h-full flex items-end">
                          <div
                            style={{ height: `${pct}%`, backgroundColor: bar.color }}
                            className="w-full rounded-t-md transition-all duration-300 shadow-2xs"
                            title={`${bar.classNo}반: ${bar.display}${bar.sub ? ` (${bar.sub})` : ''}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="mt-2 pt-1.5 border-t border-slate-200/80 flex items-start justify-around gap-2">
                {chart.bars.map((bar) => (
                  <div key={bar.classNo} className="flex flex-col items-center flex-1 min-w-0 text-center">
                    <span className="text-[11px] font-semibold text-slate-800 leading-tight">
                      {bar.classNo}반
                    </span>
                    {bar.sub && (
                      <span className="text-[10px] text-slate-500 leading-tight mt-0.5 tabular-nums whitespace-nowrap">
                        {bar.sub}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
