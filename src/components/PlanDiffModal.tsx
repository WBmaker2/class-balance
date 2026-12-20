import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, GitCompare, X } from 'lucide-react';
import type { GradeAssignmentPlan, LocalGradeRoster } from '../types/classBalance';

interface PlanDiffModalProps {
  open: boolean;
  plans: GradeAssignmentPlan[];
  roster: LocalGradeRoster;
  showRealNames: boolean;
  onClose: () => void;
}

export function PlanDiffModal({
  open,
  plans,
  roster,
  showRealNames,
  onClose,
}: PlanDiffModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [planAId, setPlanAId] = useState('');
  const [planBId, setPlanBId] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && plans.length >= 2) {
      setPlanAId(plans[0].planId);
      setPlanBId(plans[1].planId);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, plans]);

  const planA = plans.find((p) => p.planId === planAId) ?? plans[0];
  const planB = plans.find((p) => p.planId === planBId) ?? plans[1] ?? plans[0];

  const changedStudents = useMemo(() => {
    if (!planA || !planB) return [];
    const mapA = new Map<string, number>();
    const mapB = new Map<string, number>();
    for (const [c, ids] of Object.entries(planA.classAssignments)) {
      for (const id of ids) mapA.set(id, Number(c));
    }
    for (const [c, ids] of Object.entries(planB.classAssignments)) {
      for (const id of ids) mapB.set(id, Number(c));
    }
    const diffs: Array<{ anonId: string; from: number; to: number }> = [];
    for (const [id, cA] of mapA.entries()) {
      const cB = mapB.get(id) ?? 0;
      if (cA !== cB) diffs.push({ anonId: id, from: cA, to: cB });
    }
    return diffs.sort((a, b) => a.from - b.from || a.to - b.to || a.anonId.localeCompare(b.anonId));
  }, [planA, planB]);

  if (!planA || !planB) return null;

  const fmtDelta = (val: number, unit = '', lowerIsBetter = true) => {
    if (Math.abs(val) < 0.005) return <span className="text-slate-400">0{unit}</span>;
    const improved = lowerIsBetter ? val < 0 : val > 0;
    return (
      <span className={improved ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
        {val > 0 ? `+${val.toFixed(2).replace(/\.00$/, '')}` : val.toFixed(2).replace(/\.00$/, '')}
        {unit}
      </span>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
    >
      <div className="bg-white flex flex-col max-h-[88vh]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <GitCompare className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">후보안 차이(Diff) 비교</h2>
              <p className="text-xs text-slate-500">
                두 후보안 간 핵심 지표 증감과 배정 반이 변경된 학생 목록을 비교합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-4 space-y-4 overflow-y-auto">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={planA.planId}
              onChange={(e) => setPlanAId(e.target.value)}
              className="flex-1 min-w-[160px] rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {plans.map((p) => (
                <option key={p.planId} value={p.planId}>
                  기준: {p.strategyLabel} ({p.metrics.globalBalanceScore}점)
                </option>
              ))}
            </select>
            <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
            <select
              value={planB.planId}
              onChange={(e) => setPlanBId(e.target.value)}
              className="flex-1 min-w-[160px] rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {plans.map((p) => (
                <option key={p.planId} value={p.planId}>
                  비교: {p.strategyLabel} ({p.metrics.globalBalanceScore}점)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[11px] text-slate-500">균형 지수</div>
              <div className="mt-0.5 font-bold">
                {planA.metrics.globalBalanceScore} → {planB.metrics.globalBalanceScore}
              </div>
              <div className="text-[10px]">
                {fmtDelta(planB.metrics.globalBalanceScore - planA.metrics.globalBalanceScore, '점', false)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[11px] text-slate-500">성비 SD</div>
              <div className="mt-0.5 font-bold">
                {planA.metrics.maleRatioStdPct}% → {planB.metrics.maleRatioStdPct}%
              </div>
              <div className="text-[10px]">
                {fmtDelta(planB.metrics.maleRatioStdPct - planA.metrics.maleRatioStdPct, '%', true)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[11px] text-slate-500">학력 평균 SD</div>
              <div className="mt-0.5 font-bold">
                {planA.metrics.academicMeanStd} → {planB.metrics.academicMeanStd}
              </div>
              <div className="text-[10px]">
                {fmtDelta(planB.metrics.academicMeanStd - planA.metrics.academicMeanStd, '점', true)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[11px] text-slate-500">희망 짝 유지</div>
              <div className="mt-0.5 font-bold">
                {planA.metrics.keptPairSuccessCount} → {planB.metrics.keptPairSuccessCount}쌍
              </div>
              <div className="text-[10px]">
                {fmtDelta(planB.metrics.keptPairSuccessCount - planA.metrics.keptPairSuccessCount, '쌍', false)}
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-800 mb-2">
              배정 반 변경 학생 ({changedStudents.length}명)
            </div>
            {changedStudents.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-6 text-center text-xs text-slate-400">
                두 후보안의 배정 결과가 완전히 동일합니다.
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-semibold">학생</th>
                      <th className="px-3 py-1.5 text-center font-semibold">이전 반·번호</th>
                      <th className="px-3 py-1.5 text-center font-semibold">{planA.strategyLabel}</th>
                      <th className="px-3 py-1.5 text-center font-semibold">{planB.strategyLabel}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {changedStudents.slice(0, 120).map((d) => {
                      const entry = roster[d.anonId];
                      return (
                        <tr key={d.anonId}>
                          <td className="px-3 py-1.5 font-medium text-slate-800">
                            {showRealNames ? entry?.name ?? d.anonId : d.anonId}{' '}
                            <span className="font-mono text-[10px] text-slate-400">{d.anonId}</span>
                          </td>
                          <td className="px-3 py-1.5 text-center text-slate-500">
                            {entry ? `${entry.prevClass}-${String(entry.prevNo).padStart(2, '0')}` : '-'}
                          </td>
                          <td className="px-3 py-1.5 text-center">{d.from}반</td>
                          <td className="px-3 py-1.5 text-center font-bold text-indigo-700">{d.to}반</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
