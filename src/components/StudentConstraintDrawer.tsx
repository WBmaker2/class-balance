import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  HeartHandshake,
  Pin,
  Search,
  ShieldAlert,
  Truck,
  Users,
  X,
} from 'lucide-react';
import type {
  AnonymizedStudent,
  LocalGradeRoster,
  TwinGroupMode,
} from '../types/classBalance';

interface StudentConstraintDrawerProps {
  open: boolean;
  student: AnonymizedStudent | null;
  allStudents: AnonymizedStudent[];
  roster: LocalGradeRoster;
  targetClassCount: number;
  showRealNames: boolean;
  twinMode?: TwinGroupMode;
  onClose: () => void;
  onUpdateStudentConstraint: (
    anonId: string,
    patch: {
      pinnedClass?: number | null;
      excludedClasses?: number[];
      transferOut?: boolean;
      localNote?: string;
      constraintReason?: string;
    }
  ) => void;
  onToggleSeparatePair: (idA: string, idB: string) => void;
  onToggleKeepPair: (idA: string, idB: string) => void;
  onSetTwinGroupMode: (groupId: string, mode: TwinGroupMode) => void;
}

export function StudentConstraintDrawer({
  open,
  student,
  allStudents,
  roster,
  targetClassCount,
  showRealNames,
  twinMode = 'SEPARATE',
  onClose,
  onUpdateStudentConstraint,
  onToggleSeparatePair,
  onToggleKeepPair,
  onSetTwinGroupMode,
}: StudentConstraintDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [peerQuery, setPeerQuery] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [reasonDraft, setReasonDraft] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && student) {
      setPeerQuery('');
      setNoteDraft(roster[student.anonId]?.localNote ?? '');
      setReasonDraft(roster[student.anonId]?.constraintReason ?? '');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, student, roster]);

  const peerCandidates = useMemo(() => {
    if (!student || !peerQuery.trim()) return [];
    const q = peerQuery.trim().toLowerCase();
    return allStudents
      .filter((s) => {
        if (s.anonId === student.anonId) return false;
        const entry = roster[s.anonId];
        return (
          s.anonId.toLowerCase().includes(q) ||
          (showRealNames && entry?.name.toLowerCase().includes(q)) ||
          `${s.prevClass}-${entry?.prevNo ?? ''}`.includes(q)
        );
      })
      .slice(0, 8);
  }, [allStudents, peerQuery, roster, showRealNames, student]);

  if (!student) return null;

  const entry = roster[student.anonId];
  const displayName = showRealNames ? entry?.name ?? student.anonId : student.anonId;
  const classNums = Array.from({ length: targetClassCount }, (_, i) => i + 1);
  const excludedSet = new Set(student.excludedClasses ?? []);

  const toggleExcluded = (c: number) => {
    const next = new Set(excludedSet);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    onUpdateStudentConstraint(student.anonId, {
      excludedClasses: Array.from(next).sort((a, b) => a - b),
      pinnedClass: student.pinnedClass === c ? null : student.pinnedClass,
    });
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
    >
      <div className="bg-white flex flex-col max-h-[88vh]">
        {/* 헤더 */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  student.gender === 'M' ? 'bg-sky-500' : 'bg-pink-500'
                }`}
              />
              <h2 className="text-base font-bold text-slate-900">{displayName}</h2>
              <code className="font-mono text-xs text-slate-500">{student.anonId}</code>
            </div>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              이전 {student.prevClass}-{String(entry?.prevNo ?? 0).padStart(2, '0')} · 학력 {student.academicScore}점 ({student.academicTier}등급) · 생활지도 {student.behaviorWeight} · 지원 {student.supportTier}
              {student.leadFlag ? ' · 리더' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {/* 고정 반 (Pin) */}
          <div>
            <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5 mb-2">
              <Pin className="h-3.5 w-3.5 text-indigo-600" />
              특정 신설 반 고정 (Pin)
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateStudentConstraint(student.anonId, { pinnedClass: null })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  student.pinnedClass === undefined
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                고정 안 함
              </button>
              {classNums.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() =>
                    onUpdateStudentConstraint(student.anonId, {
                      pinnedClass: c,
                      excludedClasses: (student.excludedClasses ?? []).filter((x) => x !== c),
                    })
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                    student.pinnedClass === c
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-indigo-50'
                  }`}
                >
                  {c}반
                </button>
              ))}
            </div>
          </div>

          {/* 배제 반 (Exclude) */}
          <div>
            <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5 mb-2">
              <Ban className="h-3.5 w-3.5 text-rose-600" />
              배치 배제 반 (Exclude · 담임교사 자녀 회피 등)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {classNums.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleExcluded(c)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                    excludedSet.has(c)
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-rose-50'
                  }`}
                >
                  {c}반 제외
                </button>
              ))}
            </div>
          </div>

          {/* 쌍둥이 그룹 정책 오버라이드 */}
          {student.twinGroupId && (
            <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-purple-900 flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  쌍둥이 그룹 ({student.twinGroupId}) 정책
                </div>
                <div className="inline-flex rounded-lg border border-purple-200 bg-white p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onSetTwinGroupMode(student.twinGroupId!, 'SEPARATE')}
                    className={`rounded-md px-2 py-0.5 font-semibold ${
                      twinMode === 'SEPARATE' ? 'bg-purple-600 text-white' : 'text-purple-700'
                    }`}
                  >
                    분리
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTwinGroupMode(student.twinGroupId!, 'KEEP')}
                    className={`rounded-md px-2 py-0.5 font-semibold ${
                      twinMode === 'KEEP' ? 'bg-purple-600 text-white' : 'text-purple-700'
                    }`}
                  >
                    합반 희망
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 전출 예정 토글 */}
          <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer hover:bg-slate-50">
            <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Truck className="h-3.5 w-3.5 text-amber-600" />
              전출 예정자 표시 (CSV/보고서 하단 정렬 연동)
            </span>
            <input
              type="checkbox"
              checked={Boolean(student.transferOut)}
              onChange={(e) =>
                onUpdateStudentConstraint(student.anonId, { transferOut: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-amber-600"
            />
          </label>

          {/* 분리 / 희망짝 편집 */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
            <div className="text-xs font-semibold text-slate-800">
              분리 대상 / 희망 짝 페어 관리
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={peerQuery}
                onChange={(e) => setPeerQuery(e.target.value)}
                placeholder="추가할 학생 이름, 익명ID, 이전반-번호 검색"
                className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {peerCandidates.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200/70 max-h-40 overflow-y-auto">
                {peerCandidates.map((cand) => {
                  const ce = roster[cand.anonId];
                  const isSep = student.separateWith.includes(cand.anonId);
                  const isKeep = student.keepWith.includes(cand.anonId);
                  return (
                    <div
                      key={cand.anonId}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="font-medium text-slate-800">
                        {showRealNames ? ce?.name ?? cand.anonId : cand.anonId}{' '}
                        <span className="text-slate-400">
                          ({cand.anonId} · {cand.prevClass}-{ce?.prevNo ?? ''})
                        </span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleSeparatePair(student.anonId, cand.anonId)}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            isSep
                              ? 'bg-rose-600 text-white'
                              : 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                          }`}
                        >
                          {isSep ? '분리 해제' : '+분리'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleKeepPair(student.anonId, cand.anonId)}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            isKeep
                              ? 'bg-indigo-600 text-white'
                              : 'border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'
                          }`}
                        >
                          {isKeep ? '짝 해제' : '+희망짝'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {student.separateWith.map((otherId) => (
                <button
                  key={`sep-${otherId}`}
                  type="button"
                  onClick={() => onToggleSeparatePair(student.anonId, otherId)}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100"
                >
                  <ShieldAlert className="h-3 w-3" />
                  분리: {showRealNames ? roster[otherId]?.name ?? otherId : otherId}
                  <X className="h-3 w-3" />
                </button>
              ))}
              {student.keepWith.map((otherId) => (
                <button
                  key={`keep-${otherId}`}
                  type="button"
                  onClick={() => onToggleKeepPair(student.anonId, otherId)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-medium text-indigo-800 hover:bg-indigo-100"
                >
                  <HeartHandshake className="h-3 w-3" />
                  희망짝: {showRealNames ? roster[otherId]?.name ?? otherId : otherId}
                  <X className="h-3 w-3" />
                </button>
              ))}
              {student.separateWith.length === 0 && student.keepWith.length === 0 && (
                <span className="text-[11px] text-slate-400">지정된 페어가 없습니다.</span>
              )}
            </div>
          </div>

          {/* 로컬 전용 사유/메모 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-700">
                고정·배제 사유 (로컬 전용)
              </span>
              <input
                type="text"
                value={reasonDraft}
                onChange={(e) => setReasonDraft(e.target.value)}
                onBlur={() =>
                  onUpdateStudentConstraint(student.anonId, { constraintReason: reasonDraft })
                }
                placeholder="예: 담임 자녀 회피"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-700">
                학생 메모 (API 미전송)
              </span>
              <input
                type="text"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={() =>
                  onUpdateStudentConstraint(student.anonId, { localNote: noteDraft })
                }
                placeholder="참고 메모"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </label>
          </div>
        </div>

        <div className="border-t border-slate-100 px-5 py-3 flex items-center justify-between bg-slate-50">
          <span className="text-[10px] text-emerald-700 font-medium">
            Zero-PII: 사유·메모 텍스트는 브라우저에만 저장됩니다.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            완료
          </button>
        </div>
      </div>
    </dialog>
  );
}
