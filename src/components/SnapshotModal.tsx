import { useEffect, useRef, useState } from 'react';
import { Archive, Download, Lock, RotateCcw, Save, Trash2, Upload, X } from 'lucide-react';
import { triggerTextDownload } from '../services/export/promotionCsvExporter';
import type { GradeBalanceSnapshot } from '../types/classBalance';

interface SnapshotModalProps {
  open: boolean;
  onClose: () => void;
  snapshots: GradeBalanceSnapshot[];
  onSave: (title: string) => Promise<void>;
  onRestore: (snapshot: GradeBalanceSnapshot) => void;
  onDelete: (id: string) => Promise<void>;
  onExportEncrypted: (title: string, password: string) => Promise<string>;
  onImportEncrypted: (rawJson: string, password: string) => Promise<void>;
  defaultTitle: string;
}

export function SnapshotModal({
  open,
  onClose,
  snapshots,
  onSave,
  onRestore,
  onDelete,
  onExportEncrypted,
  onImportEncrypted,
  defaultTitle,
}: SnapshotModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(defaultTitle);
  const [saving, setSaving] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setTitle(defaultTitle);
      setBackupMsg(null);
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

  const handleEncryptedExport = async () => {
    setBackupMsg(null);
    try {
      const json = await onExportEncrypted(title, backupPassword);
      triggerTextDownload(
        json,
        `class-balance_백업_${new Date().toISOString().slice(0, 10)}.cbenc.json`,
        'application/json'
      );
      setBackupMsg({ ok: true, text: 'AES-GCM 암호화 백업 파일을 내려받았습니다.' });
    } catch (err) {
      setBackupMsg({ ok: false, text: err instanceof Error ? err.message : '백업 생성 실패' });
    }
  };

  const handleEncryptedImport = async (file: File | undefined) => {
    if (!file) return;
    setBackupMsg(null);
    try {
      const raw = await file.text();
      await onImportEncrypted(raw, backupPassword);
      setBackupMsg({ ok: true, text: '암호화 백업을 복호화하여 복원했습니다.' });
    } catch (err) {
      setBackupMsg({ ok: false, text: err instanceof Error ? err.message : '복원 실패' });
    }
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
      <div className="p-6 bg-white space-y-4">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Archive className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                협의회 스냅샷 &amp; 암호화 백업
              </h2>
              <p className="text-xs text-slate-500">
                IndexedDB 로컬 저장 및 학년부장↔교무부장 공유용 AES-GCM 암호화 백업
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

        <div className="flex gap-2">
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
            로컬 저장
          </button>
        </div>

        {/* 암호화 백업/복원 영역 */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
          <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-emerald-600" />
            파일 공유용 AES-GCM 암호화 백업 / 복원
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="비밀번호 (4자 이상)"
              className="flex-1 min-w-[140px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleEncryptedExport()}
              disabled={backupPassword.length < 4}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              암호화 내보내기
            </button>
            <input
              ref={backupFileRef}
              type="file"
              accept=".json,.cbenc.json"
              className="hidden"
              onChange={(e) => {
                void handleEncryptedImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => backupFileRef.current?.click()}
              disabled={backupPassword.length < 4}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5" />
              복호화 불러오기
            </button>
          </div>
          {backupMsg && (
            <div className={`text-[11px] font-medium ${backupMsg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
              {backupMsg.text}
            </div>
          )}
        </div>

        <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
          {snapshots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-7 text-center text-xs text-slate-400">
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
