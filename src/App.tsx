import { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  LayoutGrid,
  Loader2,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { ApiKeyModal } from './components/ApiKeyModal';
import { BalanceMetricsDashboard } from './components/BalanceMetricsDashboard';
import { ClassKanbanBoard } from './components/ClassKanbanBoard';
import { GradeImportPanel } from './components/GradeImportPanel';
import { PolicyConfigPanel } from './components/PolicyConfigPanel';
import { SnapshotModal } from './components/SnapshotModal';
import { useClassBalance } from './hooks/useClassBalance';
import { downloadBalanceReportHwpx } from './services/export/balanceReportHwpxBuilder';
import { generatePromotionCsv, triggerTextDownload } from './services/export/promotionCsvExporter';

type WorkspaceTab = 'BOARD' | 'POLICY' | 'IMPORT';

export function App() {
  const cb = useClassBalance();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('BOARD');
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [snapshotModalOpen, setSnapshotModalOpen] = useState(false);
  const [exportingHwpx, setExportingHwpx] = useState(false);
  const [highlightedAnonIds, setHighlightedAnonIds] = useState<string[]>([]);

  // 스왑/저장 토스트 자동 닫기
  useEffect(() => {
    if (!cb.lastSwapToast) return;
    const t = setTimeout(() => cb.setLastSwapToast(null), 5000);
    return () => clearTimeout(t);
  }, [cb.lastSwapToast, cb.setLastSwapToast]);

  const handleExportCsv = () => {
    if (!cb.activePlan) return;
    const csv = generatePromotionCsv(
      cb.activePlan,
      cb.students,
      cb.roster,
      cb.showRealNames
    );
    const safeGrade = cb.policy.gradeLabel.replace(/\s+/g, '');
    const filename = `${cb.policy.academicYear}_${safeGrade}_나이스진급용_${cb.activePlan.strategyKey}.csv`;
    triggerTextDownload(csv, filename, 'text/csv;charset=utf-8');
    cb.setLastSwapToast(
      `나이스 진급용 CSV 내려받기 완료 (${filename} · ${cb.showRealNames ? '로컬 실명 결합' : '익명 ID'})`
    );
  };

  const handleExportHwpx = async () => {
    if (!cb.activePlan) return;
    setExportingHwpx(true);
    try {
      const filename = await downloadBalanceReportHwpx({
        plan: cb.activePlan,
        students: cb.students,
        roster: cb.roster,
        policy: cb.policy,
        includeRealNames: cb.showRealNames,
      });
      cb.setLastSwapToast(`결재용 반 편성 보고서(.hwpx) 생성 완료: ${filename}`);
    } catch (err) {
      cb.setErrorBanner(
        err instanceof Error ? err.message : '.hwpx 보고서 생성 중 오류가 발생했습니다.'
      );
    } finally {
      setExportingHwpx(false);
    }
  };

  const handleRunFromPolicy = async () => {
    await cb.runOptimization();
    setActiveTab('BOARD');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f8fb] text-slate-900">
      {/* 상단 고정 헤더 & 모드 바 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md no-print">
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            {/* 브랜드 & Zero-PII 상태 배지 */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                <Scale className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-slate-900">
                    ClassBalance
                  </h1>
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    <ShieldCheck className="h-3 w-3" />
                    Zero-PII 보호
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate">
                  {cb.policy.academicYear}학년도 {cb.policy.gradeLabel} · {cb.students.length}명 → 신설 {cb.policy.targetClassCount}개 반
                  {cb.datasetSource === 'SAMPLE' ? ' (모의 데이터 체험 중)' : ''}
                </p>
              </div>
            </div>

            {/* 우측 모드 전환 & 출력 액션 */}
            <div className="flex flex-wrap items-center gap-2">
              {/* 오프라인 / Gemini 모드 스위치 */}
              <div
                className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5"
                role="group"
                aria-label="최적화 엔진 모드"
              >
                <button
                  type="button"
                  onClick={() => cb.setSolverMode('OFFLINE')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    cb.solverMode === 'OFFLINE'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <WifiOff className="h-3 w-3" />
                  오프라인 로컬
                </button>
                <button
                  type="button"
                  onClick={() => cb.setSolverMode('GEMINI')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    cb.solverMode === 'GEMINI'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  Gemini AI
                </button>
              </div>

              {/* 로컬 실명 토글 */}
              <button
                type="button"
                onClick={() => cb.setShowRealNames((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                  cb.showRealNames
                    ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                }`}
                title="실명은 브라우저 로컬 메모리에서만 결합됩니다."
              >
                {cb.showRealNames ? (
                  <>
                    <Eye className="h-3.5 w-3.5 text-slate-500" />
                    <span className="hidden sm:inline">실명 표시</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="hidden sm:inline">익명 S001</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSnapshotModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                title="IndexedDB 스냅샷 관리"
              >
                <Archive className="h-3.5 w-3.5" />
                <span className="hidden md:inline">스냅샷</span>
                {cb.snapshots.length > 0 && (
                  <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                    {cb.snapshots.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setApiModalOpen(true)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                  cb.apiKey
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span className="hidden md:inline">API 키</span>
              </button>

              <div className="h-5 w-px bg-slate-200 hidden sm:block" />

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={!cb.activePlan}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                나이스 CSV
              </button>

              <button
                type="button"
                onClick={() => void handleExportHwpx()}
                disabled={!cb.activePlan || exportingHwpx}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs disabled:opacity-50"
              >
                {exportingHwpx ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                결재 보고서 .hwpx
              </button>
            </div>
          </div>

          {/* 워크스페이스 탭 */}
          <div className="flex items-center justify-between gap-4 -mb-px" role="tablist" aria-label="작업 단계">
            <div className="flex items-center gap-1">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'BOARD'}
                onClick={() => setActiveTab('BOARD')}
                className={`cb-tab inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition ${
                  activeTab === 'BOARD' ? 'text-indigo-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                균형 비교 &amp; 드래그 보드
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'POLICY'}
                onClick={() => setActiveTab('POLICY')}
                className={`cb-tab inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition ${
                  activeTab === 'POLICY' ? 'text-indigo-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                편성 원칙 &amp; 가중치
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'IMPORT'}
                onClick={() => setActiveTab('IMPORT')}
                className={`cb-tab inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition ${
                  activeTab === 'IMPORT' ? 'text-indigo-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                기초자료 CSV &amp; Zero-PII
                {!cb.zeroPiiConfirmed && (
                  <span className="h-2 w-2 rounded-full bg-amber-500" title="Zero-PII 확인 필요" />
                )}
              </button>
            </div>

            {activeTab === 'BOARD' && (
              <button
                type="button"
                onClick={() => void cb.runOptimization()}
                disabled={cb.isSolving}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 mb-1 disabled:opacity-50"
              >
                {cb.isSolving ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Scale className="h-3 w-3" />
                )}
                재최적화 (A/B/C)
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 오류 배너 */}
      {cb.errorBanner && (
        <div className="mx-auto max-w-[1640px] w-full px-4 sm:px-6 pt-3">
          <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
            <span>{cb.errorBanner}</span>
            <button
              type="button"
              onClick={() => cb.setErrorBanner(null)}
              className="text-rose-500 hover:text-rose-800"
              aria-label="오류 닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* 메인 콘텐츠 */}
      <main className="flex-1 mx-auto max-w-[1640px] w-full px-4 sm:px-6 py-4 space-y-4">
        {activeTab === 'BOARD' && (
          <>
            {/* 후보안 A/B/C 비교 탭 바 */}
            {cb.plans.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {cb.plans.map((p) => {
                  const isActive = cb.activePlan?.planId === p.planId;
                  const clean = p.hardViolations.length === 0;
                  return (
                    <button
                      key={p.planId}
                      type="button"
                      onClick={() => {
                        cb.setActivePlanId(p.planId);
                        setHighlightedAnonIds([]);
                      }}
                      className={`rounded-2xl border p-3.5 text-left transition ${
                        isActive
                          ? 'border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {p.strategyLabel}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 shrink-0">
                            {p.source === 'GEMINI' ? 'Gemini' : '로컬'}
                          </span>
                        </div>
                        <span className="text-base font-extrabold text-indigo-700 tabular-nums">
                          {p.metrics.globalBalanceScore}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            clean ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {clean && <CheckCircle2 className="h-3 w-3" />}
                          위반 {p.hardViolations.length}건
                        </span>
                        <span className="text-slate-500">
                          성비SD {p.metrics.maleRatioStdPct.toFixed(1)}%
                        </span>
                        <span className="text-slate-500">
                          학력SD {p.metrics.academicMeanStd.toFixed(2)}
                        </span>
                        <span className="text-slate-500">
                          희망짝 {p.metrics.keptPairSuccessCount}/{p.metrics.keptPairTotalCount}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {cb.activePlan ? (
              <>
                {/* 상단: 반별 균형 비교 대시보드 */}
                <BalanceMetricsDashboard
                  plan={cb.activePlan}
                  policy={cb.policy}
                  onHighlightViolation={(ids) => setHighlightedAnonIds(ids)}
                />

                {/* 하단: 학급 칸반 드래그 맞교환 보드 */}
                <ClassKanbanBoard
                  plan={cb.activePlan}
                  studentMap={cb.studentMap}
                  roster={cb.roster}
                  showRealNames={cb.showRealNames}
                  undoCount={cb.undoStack.length}
                  highlightedAnonIds={highlightedAnonIds}
                  onClearHighlight={() => setHighlightedAnonIds([])}
                  onSwapStudents={cb.swapStudents}
                  onMoveStudent={cb.moveStudentToClass}
                  onUndo={cb.undoLastSwap}
                />
              </>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center space-y-3">
                <Scale className="mx-auto h-10 w-10 text-slate-300" />
                <p className="text-sm font-semibold text-slate-700">
                  생성된 반 편성 후보안이 없습니다.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('POLICY')}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  편성 원칙 확인 및 실행하기
                </button>
              </div>
            )}
          </>
        )}

        {activeTab === 'POLICY' && (
          <PolicyConfigPanel
            policy={cb.policy}
            solverMode={cb.solverMode}
            hasApiKey={Boolean(cb.apiKey)}
            isParsingPolicy={cb.isParsingPolicy}
            isSolving={cb.isSolving}
            statusMessage={cb.statusMessage}
            conflictReasons={cb.conflictReasons}
            conflictSuggestions={cb.conflictSuggestions}
            onUpdateMeta={cb.updatePolicyMeta}
            onUpdateHard={cb.updateHardConstraints}
            onUpdateSoft={cb.updateSoftWeights}
            onParsePolicy={cb.parsePolicyText}
            onRunOptimization={handleRunFromPolicy}
            onOpenApiKeyModal={() => setApiModalOpen(true)}
          />
        )}

        {activeTab === 'IMPORT' && (
          <GradeImportPanel
            students={cb.students}
            roster={cb.roster}
            homonymGroups={cb.homonymGroups}
            datasetSource={cb.datasetSource}
            datasetEncoding={cb.datasetEncoding}
            warnings={cb.importWarnings}
            zeroPiiConfirmed={cb.zeroPiiConfirmed}
            onConfirmZeroPii={cb.setZeroPiiConfirmed}
            onUploadCsv={cb.importCsvFile}
            onResetSample={cb.resetToSampleData}
            showRealNames={cb.showRealNames}
          />
        )}
      </main>

      {/* 하단 실시간 스왑/상태 토스트 */}
      {cb.lastSwapToast && (
        <div className="fixed bottom-4 right-4 z-40 max-w-md rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-xl flex items-center gap-3 no-print">
          <span>{cb.lastSwapToast}</span>
          <button
            type="button"
            onClick={() => cb.setLastSwapToast(null)}
            className="text-slate-400 hover:text-white"
            aria-label="알림 닫기"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 모달들 */}
      <ApiKeyModal
        open={apiModalOpen}
        onClose={() => setApiModalOpen(false)}
        apiKey={cb.apiKey}
        onSaveApiKey={cb.updateApiKey}
        deepOptimization={cb.deepOptimization}
        onToggleDeepOptimization={cb.setDeepOptimization}
      />

      <SnapshotModal
        open={snapshotModalOpen}
        onClose={() => setSnapshotModalOpen(false)}
        snapshots={cb.snapshots}
        onSave={cb.saveCurrentSnapshot}
        onRestore={cb.restoreSnapshot}
        onDelete={cb.removeSnapshot}
        defaultTitle={`${cb.policy.academicYear} ${cb.policy.gradeLabel} 반 편성 (${cb.activePlan?.strategyLabel ?? '임시저장'})`}
      />
    </div>
  );
}

export default App;
