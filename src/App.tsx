import { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  Dices,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  KeyRound,
  LayoutGrid,
  Loader2,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { ApiKeyModal } from './components/ApiKeyModal';
import { BalanceMetricsDashboard } from './components/BalanceMetricsDashboard';
import { ClassKanbanBoard } from './components/ClassKanbanBoard';
import { ColumnMappingModal } from './components/ColumnMappingModal';
import { GradeImportPanel } from './components/GradeImportPanel';
import { MultiFileMergeModal } from './components/MultiFileMergeModal';
import { PlanDiffModal } from './components/PlanDiffModal';
import { PolicyConfigPanel } from './components/PolicyConfigPanel';
import { SnapshotModal } from './components/SnapshotModal';
import { StudentConstraintDrawer } from './components/StudentConstraintDrawer';
import { TeacherLotteryModal } from './components/TeacherLotteryModal';
import { useClassBalance } from './hooks/useClassBalance';
import { downloadBalanceReportHwpx } from './services/export/balanceReportHwpxBuilder';
import { downloadExcelWorkbook } from './services/export/excelWorkbookExporter';
import { generatePromotionCsv, triggerTextDownload } from './services/export/promotionCsvExporter';
import { downloadPublicNoticeHwpx } from './services/export/publicNoticeExporter';
import { downloadTeacherNoticeHwpx } from './services/export/teacherNoticeHwpxBuilder';

type WorkspaceTab = 'BOARD' | 'POLICY' | 'IMPORT';

export function App() {
  const cb = useClassBalance();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('BOARD');
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [snapshotModalOpen, setSnapshotModalOpen] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [lotteryModalOpen, setLotteryModalOpen] = useState(false);
  const [multiMergeOpen, setMultiMergeOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [exportingHwpx, setExportingHwpx] = useState(false);
  const [highlightedAnonIds, setHighlightedAnonIds] = useState<string[]>([]);

  // 전역 Ctrl/Cmd + Z 실행취소
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (cb.undoStack.length > 0) {
          e.preventDefault();
          cb.undoLastSwap();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cb.undoLastSwap, cb.undoStack.length]);

  useEffect(() => {
    if (!cb.lastSwapToast) return;
    const t = setTimeout(() => cb.setLastSwapToast(null), 5000);
    return () => clearTimeout(t);
  }, [cb.lastSwapToast, cb.setLastSwapToast]);

  const handleExportCsv = () => {
    if (!cb.activePlan) return;
    const csv = generatePromotionCsv(cb.activePlan, cb.students, cb.roster, cb.exportOptions);
    const safeGrade = cb.policy.gradeLabel.replace(/\s+/g, '');
    const modeTag = cb.exportOptions.numberingMode === 'GENDER_SPLIT' ? '남여구분' : '통합가나다';
    const filename = `${cb.policy.academicYear}_${safeGrade}_나이스진급용_${modeTag}_${cb.activePlan.strategyKey}.csv`;
    triggerTextDownload(csv, filename, 'text/csv;charset=utf-8');
    setExportMenuOpen(false);
    cb.setLastSwapToast(`나이스 진급용 CSV 내려받기 완료 (${filename})`);
  };

  const handleExportHwpx = async () => {
    if (!cb.activePlan) return;
    setExportingHwpx(true);
    setExportMenuOpen(false);
    try {
      const filename = await downloadBalanceReportHwpx({
        plan: cb.activePlan,
        students: cb.students,
        roster: cb.roster,
        policy: cb.policy,
        exportOptions: cb.exportOptions,
        auditLogs: cb.auditLogs,
      });
      cb.setLastSwapToast(`결재용 반 편성 보고서(.hwpx) 생성 완료: ${filename}`);
    } catch (err) {
      cb.setErrorBanner(err instanceof Error ? err.message : '.hwpx 보고서 생성 오류');
    } finally {
      setExportingHwpx(false);
    }
  };

  const handleExportTeacherNotice = async () => {
    if (!cb.activePlan) return;
    setExportingHwpx(true);
    setExportMenuOpen(false);
    try {
      const filename = await downloadTeacherNoticeHwpx({
        plan: cb.activePlan,
        students: cb.students,
        roster: cb.roster,
        policy: cb.policy,
        exportOptions: cb.exportOptions,
      });
      cb.setLastSwapToast(`이전 반 담임용 배정 통보표(.hwpx) 생성 완료: ${filename}`);
    } catch (err) {
      cb.setErrorBanner(err instanceof Error ? err.message : '담임용 통보표 생성 오류');
    } finally {
      setExportingHwpx(false);
    }
  };

  const handleExportExcelWorkbook = async () => {
    if (!cb.activePlan) return;
    setExportingHwpx(true);
    setExportMenuOpen(false);
    try {
      const filename = await downloadExcelWorkbook({
        plan: cb.activePlan,
        students: cb.students,
        roster: cb.roster,
        policy: cb.policy,
        exportOptions: cb.exportOptions,
        auditLogs: cb.auditLogs,
      });
      cb.setLastSwapToast(`통합 엑셀 워크북(.xlsx) 생성 완료: ${filename}`);
    } catch (err) {
      cb.setErrorBanner(err instanceof Error ? err.message : '통합 엑셀 생성 오류');
    } finally {
      setExportingHwpx(false);
    }
  };

  const handleExportPublicNotice = async () => {
    if (!cb.activePlan) return;
    setExportingHwpx(true);
    setExportMenuOpen(false);
    try {
      const filename = await downloadPublicNoticeHwpx({
        plan: cb.activePlan,
        students: cb.students,
        roster: cb.roster,
        policy: cb.policy,
        exportOptions: cb.exportOptions,
        maskMode: 'MIDDLE',
      });
      cb.setLastSwapToast(`신학기 발표 공고표(.hwpx · 가운데 마스킹) 생성 완료: ${filename}`);
    } catch (err) {
      cb.setErrorBanner(err instanceof Error ? err.message : '공고표 생성 오류');
    } finally {
      setExportingHwpx(false);
    }
  };

  const handleQuickTransferIn = () => {
    const name = window.prompt('신규 전입생 이름을 입력하세요 (로컬 전용 저장):', '신규전입생');
    if (name === null) return;
    const isFemale = window.confirm('여학생인가요? (확인=여 / 취소=남)');
    cb.addTransferInStudent({
      name: name.trim() || '전입생',
      gender: isFemale ? 'F' : 'M',
      academicScore: 75,
      behaviorWeight: 0,
      supportTier: 0,
      leadFlag: false,
    });
  };

  const handleRunFromPolicy = async () => {
    await cb.runOptimization();
    setActiveTab('BOARD');
  };

  const editingStudent = editingStudentId ? cb.studentMap.get(editingStudentId) ?? null : null;
  const editingTwinMode = editingStudent?.twinGroupId
    ? cb.policy.hardConstraints.twinGroupOverrides?.[editingStudent.twinGroupId] ?? 'SEPARATE'
    : 'SEPARATE';

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f8fb] text-slate-900">
      {/* 상단 고정 헤더 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md no-print">
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                <Scale className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-slate-900">ClassBalance</h1>
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    <ShieldCheck className="h-3 w-3" />
                    Zero-PII 보호
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate">
                  {cb.policy.academicYear}학년도 {cb.policy.gradeLabel} · {cb.students.length}명 → 신설 {cb.policy.targetClassCount}개 반
                  {cb.datasetSource === 'SAMPLE' ? ' (모의 데이터)' : ` (${cb.datasetSource})`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* 모드 스위치 */}
              <div
                className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5"
                role="group"
                aria-label="최적화 엔진 모드"
              >
                <button
                  type="button"
                  onClick={() => cb.setSolverMode('OFFLINE')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    cb.solverMode === 'OFFLINE'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <WifiOff className="h-3 w-3" />
                  오프라인
                </button>
                <button
                  type="button"
                  onClick={() => cb.setSolverMode('GEMINI')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    cb.solverMode === 'GEMINI'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  Gemini AI
                </button>
              </div>

              <button
                type="button"
                onClick={() => cb.setShowRealNames((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                  cb.showRealNames
                    ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                }`}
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
                onClick={() => setLotteryModalOpen(true)}
                disabled={!cb.activePlan}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                title="담임교사 블라인드 공정 추첨"
              >
                <Dices className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">담임추첨</span>
              </button>

              <button
                type="button"
                onClick={handleQuickTransferIn}
                disabled={!cb.activePlan}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                title="신규 전입생 최소 영향 자동 배정"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">전입</span>
              </button>

              <button
                type="button"
                onClick={() => setSnapshotModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Archive className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">스냅샷</span>
                {cb.snapshots.length > 0 && (
                  <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-semibold tabular-nums">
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
                <span className="hidden lg:inline">API 키</span>
              </button>

              {/* 내보내기 드롭다운 (번호 규칙 + CSV + 결재 보고서 + 담임 통보표) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((v) => !v)}
                  disabled={!cb.activePlan || exportingHwpx}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs disabled:opacity-50"
                >
                  {exportingHwpx ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  결과 내보내기
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>

                {exportMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setExportMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-2 z-50 w-72 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl space-y-3">
                      <div className="space-y-2 border-b border-slate-100 pb-2.5">
                        <div className="text-[11px] font-bold text-slate-700">
                          신설 가번호 부여 규칙
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              cb.setExportOptions((prev) => ({ ...prev, numberingMode: 'INTEGRATED' }))
                            }
                            className={`rounded-lg border px-2 py-1 font-semibold ${
                              cb.exportOptions.numberingMode === 'INTEGRATED'
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                                : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            통합 가나다순
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              cb.setExportOptions((prev) => ({ ...prev, numberingMode: 'GENDER_SPLIT' }))
                            }
                            className={`rounded-lg border px-2 py-1 font-semibold ${
                              cb.exportOptions.numberingMode === 'GENDER_SPLIT'
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                                : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            남·여 분리 연번
                          </button>
                        </div>
                        <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer pt-0.5">
                          <input
                            type="checkbox"
                            checked={cb.exportOptions.transferOutLast}
                            onChange={(e) =>
                              cb.setExportOptions((prev) => ({
                                ...prev,
                                transferOutLast: e.target.checked,
                              }))
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                          />
                          전출 예정자 맨 뒤 번호 배치
                        </label>
                      </div>

                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={handleExportCsv}
                          className="w-full flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                          <div>
                            <div>나이스 진급용 CSV</div>
                            <div className="text-[10px] font-normal text-slate-400">
                              UTF-8 BOM · 수식 인젝션 방어 적용
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportExcelWorkbook()}
                          className="w-full flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <FileSpreadsheet className="h-4 w-4 text-teal-600" />
                          <div>
                            <div>통합 엑셀 워크북 (.xlsx)</div>
                            <div className="text-[10px] font-normal text-slate-400">
                              요약·통계·교차표·반별시트·조정로그
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportHwpx()}
                          className="w-full flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <FileText className="h-4 w-4 text-indigo-600" />
                          <div>
                            <div>결재용 반 편성 보고서 (.hwpx)</div>
                            <div className="text-[10px] font-normal text-slate-400">
                              검증표·5등급표·교차표·명렬·조정로그
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportTeacherNotice()}
                          className="w-full flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <FileText className="h-4 w-4 text-amber-600" />
                          <div>
                            <div>담임용 개별 배정 통보표 (.hwpx)</div>
                            <div className="text-[10px] font-normal text-slate-400">
                              이전 반별 1페이지씩 인쇄·전달용
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportPublicNotice()}
                          className="w-full flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <FileText className="h-4 w-4 text-sky-600" />
                          <div>
                            <div>신학기 발표 공고표 (.hwpx)</div>
                            <div className="text-[10px] font-normal text-slate-400">
                              가운데 마스킹(김*준) · 민감정보 제외
                            </div>
                          </div>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 탭 바 */}
          <div className="flex items-center justify-between gap-4 -mb-px" role="tablist" aria-label="작업 단계">
            <div className="flex items-center gap-1 overflow-x-auto">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'BOARD'}
                onClick={() => setActiveTab('BOARD')}
                className={`cb-tab whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition ${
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
                className={`cb-tab whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition ${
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
                className={`cb-tab whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition ${
                  activeTab === 'IMPORT' ? 'text-indigo-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                기초자료 엑셀·CSV &amp; Zero-PII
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
                {cb.isSolving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Scale className="h-3 w-3" />}
                {cb.isSolving && cb.solverProgress
                  ? `탐색 ${cb.solverProgress.progressPct}%`
                  : '재최적화 (A/B/C)'}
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
            {cb.plans.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {cb.plans.map((p) => {
                  const isActive = cb.activePlan?.planId === p.planId;
                  const clean = p.hardViolations.length === 0;
                  const badge =
                    p.source === 'GEMINI_HYBRID'
                      ? 'Gemini+수선'
                      : p.source === 'GEMINI'
                        ? 'Gemini'
                        : '로컬';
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
                            {badge}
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
                <BalanceMetricsDashboard
                  plan={cb.activePlan}
                  students={cb.students}
                  policy={cb.policy}
                  auditLogs={cb.auditLogs}
                  hasMultiplePlans={cb.plans.length >= 2}
                  onHighlightViolation={(ids) => setHighlightedAnonIds(ids)}
                  onAutoRepair={cb.autoRepairActivePlan}
                  onOpenPlanDiff={() => setDiffModalOpen(true)}
                />

                <ClassKanbanBoard
                  plan={cb.activePlan}
                  allStudents={cb.students}
                  policy={cb.policy}
                  studentMap={cb.studentMap}
                  roster={cb.roster}
                  showRealNames={cb.showRealNames}
                  undoCount={cb.undoStack.length}
                  swapReasonDraft={cb.swapReasonDraft}
                  onChangeSwapReason={cb.setSwapReasonDraft}
                  highlightedAnonIds={highlightedAnonIds}
                  onClearHighlight={() => setHighlightedAnonIds([])}
                  onSwapStudents={cb.swapStudents}
                  onMoveStudent={cb.moveStudentToClass}
                  onUndo={cb.undoLastSwap}
                  onToggleLockClass={cb.toggleLockClass}
                  onEditStudentConstraints={(id) => setEditingStudentId(id)}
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
            solverProgress={cb.solverProgress}
            statusMessage={cb.statusMessage}
            conflictReasons={cb.conflictReasons}
            conflictSuggestions={cb.conflictSuggestions}
            onUpdateMeta={cb.updatePolicyMeta}
            onUpdateHard={cb.updateHardConstraints}
            onUpdateSoft={cb.updateSoftWeights}
            onParsePolicy={cb.parsePolicyText}
            onRunOptimization={handleRunFromPolicy}
            onCancelOptimization={cb.cancelOptimization}
            onOpenApiKeyModal={() => setApiModalOpen(true)}
          />
        )}

        {activeTab === 'IMPORT' && (
          <GradeImportPanel
            students={cb.students}
            roster={cb.roster}
            homonymGroups={cb.homonymGroups}
            twinGroups={cb.twinGroups}
            datasetSource={cb.datasetSource}
            datasetEncoding={cb.datasetEncoding}
            warnings={cb.importWarnings}
            zeroPiiConfirmed={cb.zeroPiiConfirmed}
            onConfirmZeroPii={cb.setZeroPiiConfirmed}
            onUploadFile={cb.importSpreadsheetFile}
            onOpenMultiMerge={() => setMultiMergeOpen(true)}
            onResetSample={cb.resetToSampleData}
            onSetTwinGroupMode={cb.setTwinGroupMode}
            showRealNames={cb.showRealNames}
          />
        )}
      </main>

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
        apiKeyScope={cb.apiKeyScope}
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
        onExportEncrypted={cb.exportEncryptedBackup}
        onImportEncrypted={cb.importEncryptedBackup}
        defaultTitle={`${cb.policy.academicYear} ${cb.policy.gradeLabel} 반 편성 (${cb.activePlan?.strategyLabel ?? '임시저장'})`}
      />

      <ColumnMappingModal
        open={cb.mappingModalOpen}
        spreadsheet={cb.pendingSpreadsheet}
        initialMapping={cb.pendingMapping}
        onChangeSheet={cb.changePendingSheet}
        onConfirm={cb.confirmColumnMapping}
        onClose={() => cb.setMappingModalOpen(false)}
      />

      <StudentConstraintDrawer
        open={editingStudentId !== null}
        student={editingStudent}
        allStudents={cb.students}
        roster={cb.roster}
        targetClassCount={cb.policy.targetClassCount}
        showRealNames={cb.showRealNames}
        twinMode={editingTwinMode}
        onClose={() => setEditingStudentId(null)}
        onUpdateStudentConstraint={cb.updateStudentConstraint}
        onToggleSeparatePair={cb.toggleSeparatePair}
        onToggleKeepPair={cb.toggleKeepPair}
        onSetTwinGroupMode={cb.setTwinGroupMode}
      />

      <PlanDiffModal
        open={diffModalOpen}
        plans={cb.plans}
        roster={cb.roster}
        showRealNames={cb.showRealNames}
        onClose={() => setDiffModalOpen(false)}
      />

      <TeacherLotteryModal
        open={lotteryModalOpen}
        plan={cb.activePlan}
        policy={cb.policy}
        onClose={() => setLotteryModalOpen(false)}
      />

      <MultiFileMergeModal
        open={multiMergeOpen}
        onClose={() => setMultiMergeOpen(false)}
        onMerged={(merged) => {
          cb.applyMergedSpreadsheet(merged);
          setActiveTab('IMPORT');
        }}
      />
    </div>
  );
}

export default App;
