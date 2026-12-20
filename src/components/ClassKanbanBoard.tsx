import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Crown,
  HeartHandshake,
  Search,
  ShieldAlert,
  Sparkles,
  Undo2,
  Users,
} from 'lucide-react';
import { buildViolatingStudentMap } from '../services/solver/balanceVerifier';
import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  LocalGradeRoster,
} from '../types/classBalance';

interface ClassKanbanBoardProps {
  plan: GradeAssignmentPlan;
  studentMap: Map<string, AnonymizedStudent>;
  roster: LocalGradeRoster;
  showRealNames: boolean;
  undoCount: number;
  highlightedAnonIds: string[];
  onClearHighlight: () => void;
  onSwapStudents: (anonIdA: string, anonIdB: string) => void;
  onMoveStudent: (anonId: string, targetClassNo: number) => void;
  onUndo: () => void;
}

type ChipFilter = 'ALL' | 'VIOLATION' | 'HOMONYM' | 'SEPARATE' | 'SUPPORT' | 'LEADER' | 'BEHAVIOR';

const FILTER_OPTIONS: Array<{ key: ChipFilter; label: string }> = [
  { key: 'ALL', label: '전체' },
  { key: 'VIOLATION', label: '위반 학생' },
  { key: 'HOMONYM', label: '동명이인' },
  { key: 'SEPARATE', label: '쌍둥이·분리' },
  { key: 'SUPPORT', label: '지원대상' },
  { key: 'BEHAVIOR', label: '생활지도 2+' },
  { key: 'LEADER', label: '리더' },
];

export function ClassKanbanBoard({
  plan,
  studentMap,
  roster,
  showRealNames,
  undoCount,
  highlightedAnonIds,
  onClearHighlight,
  onSwapStudents,
  onMoveStudent,
  onUndo,
}: ClassKanbanBoardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ChipFilter>('ALL');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverClass, setDragOverClass] = useState<number | null>(null);
  const [dragOverChipId, setDragOverChipId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const violatingMap = useMemo(
    () => buildViolatingStudentMap(plan.hardViolations),
    [plan.hardViolations]
  );

  // 선택된 학생과 분리/동명이인/희망짝 관계인 학생 ID 세트 계산
  const selectedRelation = useMemo(() => {
    const sep = new Set<string>();
    const keep = new Set<string>();
    if (!selectedId) return { sep, keep };
    const s = studentMap.get(selectedId);
    if (!s) return { sep, keep };
    for (const id of s.separateWith) sep.add(id);
    for (const id of s.keepWith) keep.add(id);
    if (s.homonymGroupId) {
      for (const other of studentMap.values()) {
        if (other.anonId !== s.anonId && other.homonymGroupId === s.homonymGroupId) {
          sep.add(other.anonId);
        }
      }
    }
    return { sep, keep };
  }, [selectedId, studentMap]);

  const highlightSet = useMemo(() => new Set(highlightedAnonIds), [highlightedAnonIds]);

  const matchesFilter = (s: AnonymizedStudent): boolean => {
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const entry = roster[s.anonId];
      const matchId = s.anonId.toLowerCase().includes(q);
      const matchName = showRealNames && entry?.name.toLowerCase().includes(q);
      const matchPrev = `${s.prevClass}-${entry?.prevNo ?? ''}`.includes(q);
      if (!matchId && !matchName && !matchPrev) return false;
    }

    switch (filter) {
      case 'VIOLATION':
        return violatingMap.has(s.anonId);
      case 'HOMONYM':
        return Boolean(s.homonymGroupId);
      case 'SEPARATE':
        return Boolean(s.twinGroupId) || s.separateWith.length > 0;
      case 'SUPPORT':
        return s.supportTier >= 1;
      case 'BEHAVIOR':
        return s.behaviorWeight >= 2;
      case 'LEADER':
        return s.leadFlag;
      default:
        return true;
    }
  };

  const handleChipClick = (anonId: string) => {
    if (highlightedAnonIds.length > 0) onClearHighlight();
    if (!selectedId) {
      setSelectedId(anonId);
      return;
    }
    if (selectedId === anonId) {
      setSelectedId(null);
      return;
    }
    // 다른 반 학생 클릭 시 즉시 맞교환!
    let cA = -1;
    let cB = -1;
    for (const [cStr, ids] of Object.entries(plan.classAssignments)) {
      if (ids.includes(selectedId)) cA = Number(cStr);
      if (ids.includes(anonId)) cB = Number(cStr);
    }
    if (cA !== -1 && cB !== -1 && cA !== cB) {
      onSwapStudents(selectedId, anonId);
      setSelectedId(null);
    } else {
      setSelectedId(anonId);
    }
  };

  const selectedStudent = selectedId ? studentMap.get(selectedId) ?? null : null;
  const selectedEntry = selectedId ? roster[selectedId] ?? null : null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {/* 툴바 */}
      <div className="border-b border-slate-100 px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={showRealNames ? '이름·익명ID·이전반 검색' : '익명ID·이전반 검색'}
              className="w-48 sm:w-56 rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilter(opt.key)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  filter === opt.key
                    ? opt.key === 'VIOLATION'
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {selectedStudent && (
            <div className="hidden md:inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] text-indigo-800">
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <strong>
                {showRealNames ? selectedEntry?.name ?? selectedStudent.anonId : selectedStudent.anonId}
              </strong>
              <span>선택됨 — 다른 반 학생을 클릭하면 맞교환</span>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="ml-1 text-indigo-500 hover:text-indigo-900 font-bold"
              >
                ×
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onUndo}
            disabled={undoCount === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            title="최근 맞교환/이동 실행 취소"
          >
            <Undo2 className="h-3.5 w-3.5" />
            실행취소{undoCount > 0 ? ` (${undoCount})` : ''}
          </button>
        </div>
      </div>

      {/* 안내 범례 */}
      <div className="px-4 py-1.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 bg-white">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            💡 칩을 <strong>드래그</strong>해 다른 학생 위에 놓으면 맞교환, 빈 공간에 놓으면 이동됩니다. (또는 클릭 → 클릭)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-sky-500" /> 남
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-pink-500" /> 여
          </span>
          <span className="inline-flex items-center gap-1">
            <Crown className="h-3 w-3 text-amber-500" /> 리더
          </span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-teal-600" /> 특수/지원
          </span>
          <span className="inline-flex items-center gap-1">
            <HeartHandshake className="h-3 w-3 text-indigo-500" /> 희망짝
          </span>
          <span className="inline-flex items-center gap-1">
            <ShieldAlert className="h-3 w-3 text-rose-500" /> 분리·동명
          </span>
        </div>
        {highlightedAnonIds.length > 0 && (
          <button
            type="button"
            onClick={onClearHighlight}
            className="text-rose-600 font-semibold hover:underline"
          >
            강조 해제
          </button>
        )}
      </div>

      {/* 학급 칸반 컬럼 그리드 */}
      <div className="kanban-scroll overflow-x-auto p-3.5 bg-slate-50/40">
        <div className="flex gap-3 min-w-max items-start">
          {plan.classStats.map((stat) => {
            const ids = plan.classAssignments[stat.classNo] ?? [];
            const members = ids
              .map((id) => studentMap.get(id))
              .filter((s): s is AnonymizedStudent => s !== undefined);

            // 정렬: 위반 우선 → 이름 가나다순(또는 익명ID)
            const sorted = [...members].sort((a, b) => {
              const va = violatingMap.has(a.anonId) ? 0 : 1;
              const vb = violatingMap.has(b.anonId) ? 0 : 1;
              if (va !== vb) return va - vb;
              if (showRealNames) {
                const na = roster[a.anonId]?.name ?? a.anonId;
                const nb = roster[b.anonId]?.name ?? b.anonId;
                const cmp = na.localeCompare(nb, 'ko');
                if (cmp !== 0) return cmp;
              }
              return a.anonId.localeCompare(b.anonId);
            });

            const overCap = stat.totalCount > stat.effectiveCapacity;
            const hasColViolation = stat.violationCount > 0 || overCap;

            return (
              <div
                key={stat.classNo}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverClass(stat.classNo);
                }}
                onDragLeave={() => {
                  if (dragOverClass === stat.classNo) setDragOverClass(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverClass(null);
                  setDragOverChipId(null);
                  const droppedId = e.dataTransfer.getData('text/plain') || draggingId;
                  if (droppedId) {
                    onMoveStudent(droppedId, stat.classNo);
                  }
                  setDraggingId(null);
                }}
                className={`w-[216px] shrink-0 rounded-2xl border bg-white transition flex flex-col max-h-[540px] ${
                  dragOverClass === stat.classNo ? 'kanban-drop-active' : ''
                } ${
                  hasColViolation
                    ? 'border-rose-300 shadow-xs'
                    : 'border-slate-200'
                }`}
              >
                {/* 컬럼 헤더 */}
                <div
                  className={`p-3 border-b rounded-t-2xl ${
                    hasColViolation
                      ? 'bg-rose-50/90 border-rose-200'
                      : 'bg-slate-50/80 border-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      {stat.classNo}반
                      {stat.reductionApplied > 0 && (
                        <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                          -{stat.reductionApplied}감축
                        </span>
                      )}
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                        overCap ? 'text-rose-700' : 'text-slate-700'
                      }`}
                    >
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      {stat.totalCount}/{stat.effectiveCapacity}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500 tabular-nums">
                    <span>남{stat.maleCount} · 여{stat.femaleCount}</span>
                    <span>학력 {stat.academicMean.toFixed(1)}</span>
                    <span>지{stat.behaviorSum} · 리{stat.leaderCount}</span>
                  </div>
                  {selectedStudent && !ids.includes(selectedStudent.anonId) && (
                    <button
                      type="button"
                      onClick={() => {
                        onMoveStudent(selectedStudent.anonId, stat.classNo);
                        setSelectedId(null);
                      }}
                      className="mt-2 w-full rounded-lg border border-indigo-200 bg-indigo-50 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      여기로 이동 ({stat.classNo}반)
                    </button>
                  )}
                </div>

                {/* 학생 칩 리스트 */}
                <div className="kanban-scroll overflow-y-auto p-2 space-y-1.5 flex-1">
                  {sorted.map((student) => {
                    const entry = roster[student.anonId];
                    const visible = matchesFilter(student);
                    const violations = violatingMap.get(student.anonId) ?? [];
                    const isViolating = violations.length > 0;
                    const isSelected = selectedId === student.anonId;
                    const isSepPeer = selectedRelation.sep.has(student.anonId);
                    const isKeepPeer = selectedRelation.keep.has(student.anonId);
                    const isHighlighted = highlightSet.has(student.anonId);
                    const isDragging = draggingId === student.anonId;
                    const isDropTarget = dragOverChipId === student.anonId && draggingId !== student.anonId;

                    const displayLabel = showRealNames
                      ? entry?.name ?? student.anonId
                      : student.anonId;

                    return (
                      <div
                        key={student.anonId}
                        draggable
                        onDragStart={(e) => {
                          setDraggingId(student.anonId);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', student.anonId);
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDragOverClass(null);
                          setDragOverChipId(null);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverChipId(student.anonId);
                        }}
                        onDragLeave={() => {
                          if (dragOverChipId === student.anonId) setDragOverChipId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const sourceId = e.dataTransfer.getData('text/plain') || draggingId;
                          setDragOverChipId(null);
                          setDragOverClass(null);
                          setDraggingId(null);
                          if (sourceId && sourceId !== student.anonId) {
                            onSwapStudents(sourceId, student.anonId);
                          }
                        }}
                        onClick={() => handleChipClick(student.anonId)}
                        title={
                          isViolating
                            ? violations.map((v) => v.message).join('\n')
                            : `${student.anonId} · 이전 ${student.prevClass}-${entry?.prevNo ?? ''} · 학력 ${student.academicScore} · 생활지도 ${student.behaviorWeight}${entry?.localNote ? `\n메모: ${entry.localNote}` : ''}`
                        }
                        className={`group rounded-xl border px-2.5 py-1.5 cursor-grab active:cursor-grabbing select-none transition ${
                          !visible ? 'opacity-20' : ''
                        } ${isDragging ? 'student-chip-dragging' : ''} ${
                          isViolating
                            ? 'border-rose-500 bg-rose-50 violation-ring'
                            : isSelected
                              ? 'border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200'
                              : isDropTarget
                                ? 'border-indigo-500 bg-indigo-50 border-dashed ring-2 ring-indigo-200'
                                : isHighlighted
                                  ? 'border-rose-400 bg-rose-50/70 ring-2 ring-rose-200'
                                  : isSepPeer
                                    ? 'border-amber-400 bg-amber-50/80'
                                    : isKeepPeer
                                      ? 'border-indigo-300 bg-indigo-50/50'
                                      : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`inline-block h-2 w-2 rounded-full shrink-0 ${
                                student.gender === 'M' ? 'bg-sky-500' : 'bg-pink-500'
                              }`}
                            />
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {displayLabel}
                            </span>
                            {showRealNames && (
                              <span className="font-mono text-[9px] text-slate-400 shrink-0">
                                {student.anonId}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            {isViolating && (
                              <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                            )}
                            {student.leadFlag && (
                              <Crown className="h-3 w-3 text-amber-500" />
                            )}
                            {student.supportTier >= 2 && (
                              <Sparkles className="h-3 w-3 text-teal-600" />
                            )}
                            {student.keepWith.length > 0 && (
                              <HeartHandshake className="h-3 w-3 text-indigo-400" />
                            )}
                          </div>
                        </div>

                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500 tabular-nums">
                          <span>
                            {student.prevClass}반 · 학{student.academicScore}
                            {student.behaviorWeight > 0 && (
                              <span
                                className={`ml-1 font-semibold ${
                                  student.behaviorWeight >= 3
                                    ? 'text-rose-600'
                                    : student.behaviorWeight === 2
                                      ? 'text-amber-600'
                                      : 'text-slate-500'
                                }`}
                              >
                                지{student.behaviorWeight}
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-1">
                            {student.homonymGroupId && (
                              <span className="rounded bg-amber-100 px-1 text-[9px] font-semibold text-amber-800">
                                동명
                              </span>
                            )}
                            {student.twinGroupId && (
                              <span className="rounded bg-purple-100 px-1 text-[9px] font-semibold text-purple-800">
                                쌍둥
                              </span>
                            )}
                            {!student.twinGroupId && student.separateWith.length > 0 && (
                              <span className="rounded bg-rose-100 px-1 text-[9px] font-semibold text-rose-700">
                                분리
                              </span>
                            )}
                            {student.supportTier === 2 && (
                              <span className="rounded bg-teal-100 px-1 text-[9px] font-semibold text-teal-800">
                                특수
                              </span>
                            )}
                            {student.supportTier === 1 && (
                              <span className="rounded bg-slate-100 px-1 text-[9px] font-medium text-slate-600">
                                지원
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
