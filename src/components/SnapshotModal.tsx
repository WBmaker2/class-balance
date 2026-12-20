import { useEffect, useRef, useState } from 'react';
import { Archive, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type { GradeBalanceSnapshot } from '../types/classBalance';

interface SnapshotModalProps {
  open: boolean;
  onClose: () => void;
  snapshots: GradeBalanceSnapshot[];
  onSave: (title: string) => Promise<void>;
  onRestore: (snapshot: GradeBalanceSnapshot) => void;
  onDelete: (id: string) => Promise<void>;
  defaultTitle: string;
}

export function SnapshotModal({
  open,
  onClose,
  snapshots,
  onSave,
  onRestore,
  onDelete,
  defaultTitle,
}: SnapshotModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(defaultTitle);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setTitle(defaultTitle);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, defaultTitle]);

  const handleSave = async () => {
    setSaving(true);
    await onSave(title);
    setSaving(false);
    setTitle('');
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
    >
      <div className="p-6 bg-white">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Archive className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                협의회 시뮬레이션 스냅샷 (IndexedDB)
              </h2>
              <p className="text-xs text-slate-500">
                모든 스냅샷은 브라우저 로컬에만 저장되며 서버로 전송되지 않습니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="예: 2차 학년협의회 수정안 (6학년 7반)"
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            현재 상태 저장
          </button>
        </div>

        <div className="mt-4 max-h-72 overflow-y-auto space-y-2 pr-1">
          {snapshots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              저장된 스냅샷이 없습니다.
            </div>
          ) : (
            snapshots.map((snap) => {
              const active = snap.plans.find((p) => p.planId === snap.activePlanId) ?? snap.plans[0];
              return (
                <div
                  key={snap.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900">{snap.title}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      {new Date(snap.savedAt).toLocaleString('ko-KR')} · {snap.students.length}명 / {snap.policy.targetClassCount}개 반
                      {active ? ` · 균형 지수 ${active.metrics.globalBalanceScore} · 위반 ${active.hardViolations.length}건` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onRestore(snap);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      복원
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDelete(snap.id)}
                      aria-label="스냅샷 삭제"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </dialog>
  );
}
