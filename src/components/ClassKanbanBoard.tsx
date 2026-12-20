import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Ban,
  Crown,
  HeartHandshake,
  Lock,
  Pin,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  Truck,
  Undo2,
  Unlock,
  Users,
} from 'lucide-react';
import { buildViolatingStudentMap } from '../services/solver/balanceVerifier';
import { recommendSwapsForStudent } from '../services/solver/swapRecommender';
import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
  LocalGradeRoster,
} from '../types/classBalance';

interface ClassKanbanBoardProps {
  plan: GradeAssignmentPlan;
  allStudents: AnonymizedStudent[];
  policy: GradePolicy;
  studentMap: Map<string, AnonymizedStudent>;
  roster: LocalGradeRoster;
  showRealNames: boolean;
  undoCount: number;
  swapReasonDraft: string;
  onChangeSwapReason: (reason: string) => void;
  highlightedAnonIds: string[];
  onClearHighlight: () => void;
  onSwapStudents: (anonIdA: string, anonIdB: string, source: 'DRAG' | 'CLICK') => void;
  onMoveStudent: (anonId: string, targetClassNo: number) => void;
  onUndo: () => void;
  onToggleLockClass: (classNo: number) => void;
  onEditStudentConstraints: (anonId: string) => void;
}

type ChipFilter =
  | 'ALL'
  | 'VIOLATION'
  | 'HOMONYM'
  | 'SEPARATE'
  | 'PINNED'
  | 'SUPPORT'
  | 'BEHAVIOR'
  | 'LEADER'
  | 'TRANSFER';

const FILTER_OPTIONS: Array<{ key: ChipFilter; label: string }> = [
  { key: 'ALL', label: '전체' },
  { key: 'VIOLATION', label: '위반' },
  { key: 'HOMONYM', label: '동명이인' },
  { key: 'SEPARATE', label: '쌍둥이·분리' },
  { key: 'PINNED', label: '고정·배제' },
  { key: 'SUPPORT', label: '지원대상' },
  { key: 'BEHAVIOR', label: '지도 2+' },
  { key: 'LEADER', label: '리더' },
  { key: 'TRANSFER', label: '전출예정' },
];

export function ClassKanbanBoard({
  plan,
  allStudents,
  policy,
  studentMap,
  roster,
  showRealNames,
  undoCount,
  swapReasonDraft,
  onChangeSwapReason,
  highlightedAnonIds,
  onClearHighlight,
  onSwapStudents,
  onMoveStudent,
  onUndo,
  onToggleLockClass,
  onEditStudentConstraints,
}: ClassKanbanBoardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ChipFilter>('ALL');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverClass, setDragOverClass] = useState<number | null>(null);
  const [dragOverChipId, setDragOverChipId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileClassTab, setMobileClassTab] = useState<number | 'ALL'>('ALL');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Esc 키로 선택 해제
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedId) {
        setSelectedId(null);
        setLiveAnnouncement('학생 선택이 해제되었습니다.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId]);

  const violatingMap = useMemo(
    () => buildViolatingStudentMap(plan.hardViolations),
    [plan.hardViolations]
  );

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
  const lockedSet = useMemo(
    () => new Set(policy.hardConstraints.lockedClasses ?? []),
    [policy.hardConstraints.lockedClasses]
  );

  // 선택된 학생에 대한 Top-5 스마트 스왑 추천
  const recommendations = useMemo(() => {
    if (!selectedId) return [];
    return recommendSwapsForStudent(plan, selectedId, allStudents, policy, 5);
  }, [allStudents, plan, policy, selectedId]);

  const recPartnerMap = useMemo(() => {
    const map = new Map<string, { deltaScore: number; deltaV: number; reasons: string[] }>();
    for (const r of recommendations) {
      if (r.kind === 'SWAP' && r.partnerAnonId) {
        map.set(r.partnerAnonId, {
          deltaScore: r.deltaBalanceScore,
          deltaV: r.deltaViolations,
          reasons: r.reasons,
        });
      }
    }
    return map;
  }, [recommendations]);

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
      case 'PINNED':
        return s.pinnedClass !== undefined || Boolean(s.excludedClasses?.length);
      case 'SUPPORT':
        return s.supportTier >= 1;
      case 'BEHAVIOR':
        return s.behaviorWeight >= 2;
      case 'LEADER':
        return s.leadFlag;
      case 'TRANSFER':
        return Boolean(s.transferOut);
      default:
        return true;
    }
  };

  const handleChipClick = (anonId: string) => {
    if (highlightedAnonIds.length > 0) onClearHighlight();
    if (!selectedId) {
      setSelectedId(anonId);
      setLiveAnnouncement(`${showRealNames ? roster[anonId]?.name ?? anonId : anonId} 선택됨`);
      return;
    }
    if (selectedId === anonId) {
      setSelectedId(null);
      setLiveAnnouncement('선택 해제');
      return;
    }
    let cA = -1;
    let cB = -1;
    for (const [cStr, ids] of Object.entries(plan.classAssignments)) {
      if (ids.includes(selectedId)) cA = Number(cStr);
      if (ids.includes(anonId)) cB = Number(cStr);
    }
    if (cA !== -1 && cB !== -1 && cA !== cB) {
      onSwapStudents(selectedId, anonId, 'CLICK');
      setLiveAnnouncement(`${selectedId}와 ${anonId} 맞교환 완료`);
      setSelectedId(null);
    } else {
      setSelectedId(anonId);
    }
  };

  const selectedStudent = selectedId ? studentMap.get(selectedId) ?? null : null;
  const selectedEntry = selectedId ? roster[selectedId] ?? null : null;

  const visibleStats =
    mobileClassTab === 'ALL'
      ? plan.classStats
      : plan.classStats.filter((st) => st.classNo === mobileClassTab);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {/* 스크린리더용 실시간 알림 */}
      <div className="sr-only" role="status" aria-live="polite">
        {liveAnnouncement}
      </div>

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
              className="w-44 sm:w-52 rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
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

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={swapReasonDraft}
            onChange={(e) => onChangeSwapReason(e.target.value)}
            placeholder="맞교환 사유(로그 기록, 선택)"
            className="w-40 sm:w-44 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] focus:border-indigo-500 focus:outline-none"
          />
          {selectedStudent && (
            <div className="hidden xl:inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] text-indigo-800">
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <strong>
                {showRealNames ? selectedEntry?.name ?? selectedStudent.anonId : selectedStudent.anonId}
              </strong>
              <span>선택됨 (Esc 취소)</span>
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
            title="최근 맞교환/이동 실행 취소 (Ctrl/Cmd+Z)"
          >
            <Undo2 className="h-3.5 w-3.5" />
            실행취소{undoCount > 0 ? ` (${undoCount})` : ''}
          </button>
        </div>
      </div>

      {/* 모바일/태블릿용 반 선택 탭 */}
      <div className="md:hidden px-3 py-2 border-b border-slate-100 flex items-center gap-1 overflow-x-auto bg-white">
        <button
          type="button"
          onClick={() => setMobileClassTab('ALL')}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold shrink-0 ${
            mobileClassTab === 'ALL' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
          }`}
        >
          전체
        </button>
        {plan.classStats.map((st) => (
          <button
            key={st.classNo}
            type="button"
            onClick={() => setMobileClassTab(st.classNo)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold shrink-0 ${
              mobileClassTab === st.classNo
                ? 'bg-indigo-600 text-white'
                : st.violationCount > 0
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {st.classNo}반
          </button>
        ))}
      </div>

      {/* 범례 */}
      <div className="px-4 py-1.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 bg-white">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            💡 드래그 맞교환/이동 (또는 클릭→클릭) · 톱니(⚙) 아이콘으로 <strong>반 고정/배제·페어 편집</strong>
          </span>
          <span className="inline-flex items-center gap-1">
            <Pin className="h-3 w-3 text-indigo-600" /> 고정
          </span>
          <span className="inline-flex items-center gap-1">
            <Ban className="h-3 w-3 text-rose-600" /> 배제
          </span>
          <span className="inline-flex items-center gap-1">
            <Crown className="h-3 w-3 text-amber-500" /> 리더
          </span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-teal-600" /> 특수
          </span>
          <span className="inline-flex items-center gap-1">
            <Truck className="h-3 w-3 text-amber-600" /> 전출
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

      {/* 칸반 컬럼 그리드 */}
      <div className="kanban-scroll overflow-x-auto p-3.5 bg-slate-50/40">
        <div className={`flex gap-3 ${mobileClassTab === 'ALL' ? 'min-w-max' : ''} items-start`}>
          {visibleStats.map((stat) => {
            const ids = plan.classAssignments[stat.classNo] ?? [];
            const members = ids
              .map((id) => studentMap.get(id))
              .filter((s): s is AnonymizedStudent => s !== undefined);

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
            const isLocked = lockedSet.has(stat.classNo);
            const hasColViolation = stat.violationCount > 0 || overCap;

            return (
              <div
                key={stat.classNo}
                onDragOver={(e) => {
                  if (isLocked) return;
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
                  if (isLocked) return;
                  const droppedId = e.dataTransfer.getData('text/plain') || draggingId;
                  if (droppedId) {
                    onMoveStudent(droppedId, stat.classNo);
                  }
                  setDraggingId(null);
                }}
                className={`${mobileClassTab === 'ALL' ? 'w-[220px] shrink-0' : 'w-full'} rounded-2xl border bg-white transition flex flex-col max-h-[540px] ${
                  dragOverClass === stat.classNo ? 'kanban-drop-active' : ''
                } ${
                  hasColViolation
                    ? 'border-rose-300 shadow-xs'
                    : isLocked
                      ? 'border-amber-300 ring-1 ring-amber-200'
                      : 'border-slate-200'
                }`}
              >
                <div
                  className={`p-3 border-b rounded-t-2xl ${
                    hasColViolation
                      ? 'bg-rose-50/90 border-rose-200'
                      : isLocked
                        ? 'bg-amber-50/80 border-amber-200'
                        : 'bg-slate-50/80 border-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      {stat.classNo}반
                      <button
                        type="button"
                        onClick={() => onToggleLockClass(stat.classNo)}
                        aria-label={`${stat.classNo}반 ${isLocked ? '잠금 해제' : '잠금'}`}
                        title={isLocked ? '잠금 해제 (재최적화 허용)' : '반 잠금 (재최적화/수선 시 변경 금지)'}
                        className={`rounded p-0.5 transition ${
                          isLocked
                            ? 'bg-amber-200 text-amber-900'
                            : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'
                        }`}
                      >
                        {isLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                      </button>
                      {stat.reductionApplied > 0 && (
                        <span className="rounded bg-teal-100 px-1 py-0.5 text-[10px] font-semibold text-teal-800">
                          -{stat.reductionApplied}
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
                  {selectedStudent && !ids.includes(selectedStudent.anonId) && !isLocked && (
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
                    const recInfo = recPartnerMap.get(student.anonId);
                    const isDragging = draggingId === student.anonId;
                    const isDropTarget =
                      dragOverChipId === student.anonId && draggingId !== student.anonId;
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
                            onSwapStudents(sourceId, student.anonId, 'DRAG');
                          }
                        }}
                        onClick={() => handleChipClick(student.anonId)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onEditStudentConstraints(student.anonId);
                        }}
                        title={
                          isViolating
                            ? violations.map((v) => v.message).join('\n')
                            : `${student.anonId} · 이전 ${student.prevClass}-${entry?.prevNo ?? ''} · 학력 ${student.academicScore} · 지도 ${student.behaviorWeight}${entry?.constraintReason ? `\n사유: ${entry.constraintReason}` : ''}${entry?.localNote ? `\n메모: ${entry.localNote}` : ''}`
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
                                  : recInfo
                                    ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-300'
                                    : isSepPeer
                                    ? 'border-amber-400 bg-amber-50/80'
                                    : isKeepPeer
                                      ? 'border-indigo-300 bg-indigo-50/50'
                                      : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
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
                            {isViolating && <AlertCircle className="h-3.5 w-3.5 text-rose-600" />}
                            {student.pinnedClass !== undefined && (
                              <Pin className="h-3 w-3 text-indigo-600" />
                            )}
                            {student.excludedClasses && student.excludedClasses.length > 0 && (
                              <Ban className="h-3 w-3 text-rose-500" />
                            )}
                            {student.leadFlag && <Crown className="h-3 w-3 text-amber-500" />}
                            {student.supportTier >= 2 && (
                              <Sparkles className="h-3 w-3 text-teal-600" />
                            )}
                            {student.transferOut && <Truck className="h-3 w-3 text-amber-600" />}
                            {student.keepWith.length > 0 && (
                              <HeartHandshake className="h-3 w-3 text-indigo-400" />
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEditStudentConstraints(student.anonId);
                              }}
                              aria-label={`${displayLabel} 제약 편집`}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition"
                            >
                              <Settings2 className="h-3 w-3" />
                            </button>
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
                              <span className="rounded bg-rose-100 px-1 text-[9px] font-semibold text-rose-700 inline-flex items-center gap-0.5">
                                <ShieldAlert className="h-2.5 w-2.5" />
                                분리
                              </span>
                            )}
                            {student.supportTier === 2 && (
                              <span className="rounded bg-teal-100 px-1 text-[9px] font-semibold text-teal-800">
                                특수
                              </span>
                            )}
                            {recInfo && (
                              <span
                                className="rounded bg-emerald-600 px-1 text-[9px] font-bold text-white"
                                title={recInfo.reasons.join(' · ')}
                              >
                                {recInfo.deltaV < 0
                                  ? `해소${Math.abs(recInfo.deltaV)}`
                                  : `${recInfo.deltaScore >= 0 ? '+' : ''}${recInfo.deltaScore.toFixed(1)}`}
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
