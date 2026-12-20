import { useEffect, useRef, useState } from 'react';
import { Files, Layers, Plus, Trash2, X } from 'lucide-react';
import {
  loadFilesForMerge,
  mergeSpreadsheetItems,
  type MergeFileItem,
} from '../services/privacy/multiFileMerger';
import type { RawSpreadsheetData } from '../types/classBalance';

interface MultiFileMergeModalProps {
  open: boolean;
  onClose: () => void;
  onMerged: (merged: RawSpreadsheetData) => void;
}

export function MultiFileMergeModal({
  open,
  onClose,
  onMerged,
}: MultiFileMergeModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<MergeFileItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setError(null);
      setWarnings([]);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleAddFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    try {
      const loaded = await loadFilesForMerge(Array.from(fileList));
      setItems((prev) => [...prev, ...loaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '파일을 읽지 못했습니다.');
    }
  };

  const handleMerge = () => {
    setError(null);
    try {
      const report = mergeSpreadsheetItems(items);
      setWarnings(report.warnings);
      onMerged(report.merged);
      setItems([]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '병합 오류');
    }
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
      <div className="bg-white p-6 space-y-4">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                다중 파일(반별 엑셀·CSV) 일괄 병합
              </h2>
              <p className="text-xs text-slate-500">
                1반~N반 담임이 제출한 파일을 한꺼번에 선택하면 파일명에서 반 번호를 자동 추론해 합칩니다.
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

        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.xlsx,.xls"
          className="hidden"
          onChange={(e) => {
            void handleAddFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 py-5 text-xs font-semibold text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40 flex items-center justify-center gap-2"
        >
          <Plus className="h-4 w-4 text-indigo-600" />
          반별 엑셀(.xlsx/.xls)·CSV 파일 여러 개 추가
        </button>

        {items.length > 0 && (
          <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
            {items.map((it) => (
              <div key={it.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={it.enabled}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) => (x.id === it.id ? { ...x, enabled: e.target.checked } : x))
                      )
                    }
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <Files className="h-4 w-4 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-800">{it.fileName}</div>
                    <div className="text-[10px] text-slate-400">
                      시트: {it.sheetName} · {it.rows.length}명 · {it.detectedEncoding}
                    </div>
                  </div>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-slate-500">이전반</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={it.inferredPrevClass}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) =>
                          x.id === it.id
                            ? { ...x, inferredPrevClass: Math.max(1, Number(e.target.value) || 1) }
                            : x
                        )
                      )
                    }
                    className="w-14 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold text-indigo-700 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                    aria-label="파일 제거"
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}
        {warnings.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {warnings.join(' / ')}
          </div>
        )}

        <div className="flex items-center justify-between border-t border-slate-100 pt-4">
          <span className="text-[11px] text-slate-500 tabular-nums">
            선택된 파일: {items.filter((i) => i.enabled).length}개 · 총{' '}
            {items.filter((i) => i.enabled).reduce((a, b) => a + b.rows.length, 0)}명
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleMerge}
              disabled={items.filter((i) => i.enabled).length === 0}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              통합 병합 및 익명화 불러오기
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
