import { useEffect, useRef, useState } from 'react';
import { Columns3, FileSpreadsheet, X } from 'lucide-react';
import type {
  CanonicalColumnField,
  ColumnMapping,
  RawSpreadsheetData,
} from '../types/classBalance';

interface ColumnMappingModalProps {
  open: boolean;
  spreadsheet: RawSpreadsheetData | null;
  initialMapping: ColumnMapping;
  onChangeSheet: (sheetName: string) => Promise<void>;
  onConfirm: (mapping: ColumnMapping) => void;
  onClose: () => void;
}

const FIELD_META: Array<{ key: CanonicalColumnField; label: string; required?: boolean; hint: string }> = [
  { key: 'prevClass', label: '이전 반', hint: '예: 1, 2, 3' },
  { key: 'prevNo', label: '이전 번호', required: true, hint: '예: 1~30' },
  { key: 'name', label: '성명', required: true, hint: '로컬에서만 S001로 분리' },
  { key: 'gender', label: '성별', hint: '남/여 또는 M/F' },
  { key: 'academicScore', label: '학력 점수/등급', hint: '0~100 또는 1~5' },
  { key: 'behaviorWeight', label: '생활지도 가중치', hint: '0~3 (높을수록 집중)' },
  { key: 'supportTier', label: '지원 단계/특수교육', hint: '0/1/2 (2는 정원감축)' },
  { key: 'leadFlag', label: '리더 여부', hint: 'Y / O / 리더' },
  { key: 'twinGroup', label: '쌍둥이 그룹', hint: '예: T1, T2' },
  { key: 'separateWith', label: '분리 대상(갈등)', hint: '예: 1-5;2-12' },
  { key: 'keepWith', label: '희망 짝', hint: '예: 1-6;2-14' },
  { key: 'pinnedClass', label: '고정 반(Pin)', hint: '반드시 배치할 신설 반' },
  { key: 'excludedClasses', label: '배제 반(Exclude)', hint: '예: 1;3' },
  { key: 'transferOut', label: '전출 예정', hint: 'Y / 전출' },
  { key: 'localNote', label: '비고/로컬 메모', hint: 'API 절대 미전송' },
];

export function ColumnMappingModal({
  open,
  spreadsheet,
  initialMapping,
  onChangeSheet,
  onConfirm,
  onClose,
}: ColumnMappingModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mapping, setMapping] = useState<ColumnMapping>(initialMapping);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && spreadsheet) {
      setMapping(initialMapping);
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, spreadsheet, initialMapping]);

  if (!spreadsheet) return null;

  const previewRows = spreadsheet.rows.slice(0, 3);

  const handleConfirm = () => {
    if (!mapping.name && !mapping.prevNo) {
      setError('[성명] 또는 [번호] 컬럼을 최소 1개 이상 선택해 주세요.');
      return;
    }
    onConfirm(mapping);
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
    >
      <div className="bg-white flex flex-col max-h-[88vh]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Columns3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                파일 컬럼 매핑 확인
              </h2>
              <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {spreadsheet.fileName} · {spreadsheet.rows.length}행 · {spreadsheet.detectedEncoding}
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

        <div className="overflow-y-auto px-6 py-4 space-y-4">
          {spreadsheet.sheetNames.length > 1 && (
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs">
              <span className="font-semibold text-slate-700">엑셀 시트 선택:</span>
              <select
                value={spreadsheet.selectedSheet}
                onChange={(e) => void onChangeSheet(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium focus:border-indigo-500 focus:outline-none"
              >
                {spreadsheet.sheetNames.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {FIELD_META.map((f) => (
              <label key={f.key} className="block rounded-xl border border-slate-200 p-2.5 bg-slate-50/40">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-800">
                    {f.label}
                    {f.required && <span className="text-rose-500 ml-0.5">*</span>}
                  </span>
                  <span className="text-[10px] text-slate-400">{f.hint}</span>
                </div>
                <select
                  value={mapping[f.key] ?? ''}
                  onChange={(e) =>
                    setMapping((prev) => ({
                      ...prev,
                      [f.key]: e.target.value || undefined,
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">(연결 안 함)</option>
                  {spreadsheet.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          {/* 원본 미리보기 */}
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  {spreadsheet.headers.slice(0, 8).map((h) => (
                    <th key={h} className="px-2.5 py-1.5 text-left font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.map((r, i) => (
                  <tr key={i}>
                    {spreadsheet.headers.slice(0, 8).map((h) => (
                      <td key={h} className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap">
                        {r[h] || '-'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-6 py-3 bg-slate-50">
          <span className="text-[11px] text-slate-500">
            매핑 설정은 다음 업로드를 위해 브라우저에 자동 기억됩니다.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/70"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              매핑 적용 및 익명화 불러오기
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
