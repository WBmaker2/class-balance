import type { GradeAssignmentPlan, GradePolicy } from '../types/classBalance';

interface PrevClassHeatmapProps {
  plan: GradeAssignmentPlan;
  policy: GradePolicy;
}

/**
 * 이전 반 → 신설 반 교차 분포 히트맵
 * - 1명(고립 위험)은 장미색 테두리로, 평균 대비 과밀 배정은 진한 남색으로 강조
 */
export function PrevClassHeatmap({ plan, policy }: PrevClassHeatmapProps) {
  const prevClasses = Array.from(
    new Set(plan.classStats.flatMap((st) => Object.keys(st.prevClassCounts).map(Number)))
  ).sort((a, b) => a - b);

  if (prevClasses.length === 0) return null;

  let maxCount = 1;
  for (const st of plan.classStats) {
    for (const v of Object.values(st.prevClassCounts)) {
      if (v > maxCount) maxCount = v;
    }
  }
  const avg = plan.metrics.totalStudents / Math.max(1, prevClasses.length * plan.classStats.length);
  const minFriends = policy.hardConstraints.minPrevClassmates;

  const getCellStyle = (cnt: number): string => {
    if (cnt === 0) return 'bg-slate-50 text-slate-300';
    if (minFriends > 0 && cnt - 1 < minFriends) {
      return 'bg-rose-100 text-rose-800 font-bold ring-1 ring-inset ring-rose-300';
    }
    const ratio = cnt / Math.max(1, maxCount);
    if (ratio >= 0.9 && cnt > avg + 1.5) return 'bg-indigo-700 text-white font-bold';
    if (ratio >= 0.7) return 'bg-indigo-200 text-indigo-950 font-semibold';
    if (ratio >= 0.45) return 'bg-indigo-100 text-indigo-900';
    return 'bg-indigo-50 text-indigo-800';
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="font-semibold text-slate-700">
          이전 반 → 신설 반 교차 분포 히트맵 (평균 {avg.toFixed(1)}명/셀)
        </span>
        <div className="flex items-center gap-3 text-[10px]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-rose-200 ring-1 ring-rose-300" />
            고립 위험({minFriends}명 미만)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-indigo-100" />
            적정 분산
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-indigo-700" />
            집중 과밀
          </span>
        </div>
      </div>

      <div className="cb-table-wrap">
        <table className="cb-table text-xs tabular-nums">
          <thead>
            <tr className="text-slate-600">
              <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">이전 ＼ 신설</th>
              {plan.classStats.map((st) => (
                <th key={st.classNo} className="px-2.5 py-2 text-center font-semibold">
                  {st.classNo}반
                </th>
              ))}
              <th className="px-2.5 py-2 text-center font-semibold">합계</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {prevClasses.map((pc) => {
              const rowSum = plan.classStats.reduce(
                (acc, st) => acc + (st.prevClassCounts[pc] ?? 0),
                0
              );
              return (
                <tr key={pc}>
                  <th className="px-3 py-1.5 text-left font-semibold text-slate-800 whitespace-nowrap">
                    이전 {pc}반
                  </th>
                  {plan.classStats.map((st) => {
                    const cnt = st.prevClassCounts[pc] ?? 0;
                    return (
                      <td key={st.classNo} className="p-1 text-center">
                        <div
                          className={`rounded-md py-1 text-[11px] ${getCellStyle(cnt)}`}
                          title={`이전 ${pc}반 → 신설 ${st.classNo}반: ${cnt}명`}
                        >
                          {cnt}
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-2.5 py-1.5 text-center font-semibold text-slate-600">
                    {rowSum}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
