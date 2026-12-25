import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, X, XCircle } from 'lucide-react';
import { GEMINI_MODEL, testGeminiApiConnection } from '../services/gemini/geminiClient';
import type { ApiKeyStorageScope } from '../types/classBalance';

interface ApiKeyModalProps {
  open: boolean;
  onClose: () => void;
  apiKey: string;
  apiKeyScope: ApiKeyStorageScope;
  onSaveApiKey: (key: string, scope: ApiKeyStorageScope) => void;
  deepOptimization: boolean;
  onToggleDeepOptimization: (val: boolean) => void;
}

export function ApiKeyModal({
  open,
  onClose,
  apiKey,
  apiKeyScope,
  onSaveApiKey,
  deepOptimization,
  onToggleDeepOptimization,
}: ApiKeyModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(apiKey);
  const [scope, setScope] = useState<ApiKeyStorageScope>(apiKeyScope);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setDraft(apiKey);
      setScope(apiKeyScope);
      setTestResult(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, apiKey, apiKeyScope]);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testGeminiApiConnection(draft);
    setTestResult({ ok: res.ok, message: res.message });
    setTesting(false);
  };

  const handleSave = () => {
    onSaveApiKey(draft, scope);
    onClose();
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
      <div className="p-6 bg-white">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Gemini API 키 설정 (BYOK)
              </h2>
              <p className="text-xs text-slate-500">
                모델: <code className="font-mono text-indigo-700">{GEMINI_MODEL}</code>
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

        <div className="mt-4 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 flex gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Zero-PII 보호 원칙:</strong> 학생 실명과 원본 메모는 절대 외부로 전송되지 않습니다. API에는 익명 ID(<code>S001~S300</code>)와 추상 가중치·정수 제약만 전달되며 <code>store: false</code>로 호출됩니다.
          </p>
        </div>

        <div className="mt-4 space-y-3">
          <label className="block text-sm font-medium text-slate-700">
            Google AI Studio API 키
          </label>
          <div className="relative flex items-center">
            <input
              type={showKey ? 'text' : 'password'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="AIzaSy..."
              autoComplete="off"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm font-mono text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? '키 숨기기' : '키 보기'}
              className="absolute right-2.5 rounded p-1 text-slate-400 hover:text-slate-700"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {/* 저장 범위 선택 (공용 PC 보안) */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2">
            <div className="text-xs font-semibold text-slate-800">API 키 저장 범위</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label
                className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${
                  scope === 'SESSION' ? 'border-indigo-500 bg-indigo-50/70' : 'border-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="apiKeyScope"
                  checked={scope === 'SESSION'}
                  onChange={() => setScope('SESSION')}
                  className="mt-0.5"
                />
                <div>
                  <div className="font-semibold text-slate-800">이 창에서만 사용 (기본)</div>
                  <div className="text-[10px] text-slate-500">탭을 닫으면 자동 삭제 · 공용 PC 안전</div>
                </div>
              </label>
              <label
                className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${
                  scope === 'LOCAL' ? 'border-indigo-500 bg-indigo-50/70' : 'border-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="apiKeyScope"
                  checked={scope === 'LOCAL'}
                  onChange={() => setScope('LOCAL')}
                  className="mt-0.5"
                />
                <div>
                  <div className="font-semibold text-slate-800">이 브라우저에 기억</div>
                  <div className="text-[10px] text-slate-500">혼자 쓰는 PC에서만 선택하세요</div>
                </div>
              </label>
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
            <input
              type="checkbox"
              checked={deepOptimization}
              onChange={(e) => onToggleDeepOptimization(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <div className="text-xs">
              <div className="font-semibold text-slate-800">
                심층 최적화 모드 (thinking_level: high / 로컬 탐색 2배+)
              </div>
              <div className="text-slate-500 mt-0.5">
                갈등 쌍·고정 반 제약이 많을 때 탐색 횟수를 높여 위반 0건 해를 찾습니다.
              </div>
            </div>
          </label>

          {testResult && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || !draft.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            연결 테스트
          </button>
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
              onClick={handleSave}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs"
            >
              저장
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
