import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadSampleGradeDataset } from '../data/sampleGradeData';
import {
  optimizeClassBalanceWithGemini,
  parseGradePolicyWithGemini,
} from '../services/gemini/classBalancePipeline';
import { readSpreadsheetFile } from '../services/privacy/excelImporter';
import {
  autoDetectColumnMapping,
  buildImportResultFromMappedRows,
} from '../services/privacy/gradeAnonymizer';
import { buildVerifiedPlan, verifyClassAssignment } from '../services/solver/balanceVerifier';
import {
  assignNewTransferIn,
  rebalanceAfterTransferOut,
} from '../services/solver/incrementalUpdater';
import {
  repairAssignmentLocally,
  solveClassBalanceLocally,
  type SolverProgressEvent,
} from '../services/solver/localBalanceSolver';
import type {
  SolverWorkerRequest,
  SolverWorkerResponse,
} from '../services/solver/solverWorker';
import {
  deleteSnapshot,
  listSnapshots,
  loadColumnMappingPreset,
  loadSavedApiKey,
  loadSavedApiKeyScope,
  loadSavedDeepOpt,
  loadSavedSolverMode,
  saveApiKey,
  saveColumnMappingPreset,
  saveDeepOpt,
  saveSnapshot,
  saveSolverMode,
} from '../services/storage/balanceDb';
import {
  decryptSnapshotBackup,
  encryptSnapshotBackup,
} from '../services/storage/cryptoBackup';
import type {
  AnonymizedStudent,
  ApiKeyStorageScope,
  AuditLogEntry,
  ColumnMapping,
  ExportOptions,
  GradeAssignmentPlan,
  GradeBalanceSnapshot,
  GradePolicy,
  HardConstraints,
  HomonymGroupSummary,
  LocalGradeRoster,
  RawSpreadsheetData,
  SoftWeights,
  SolverMode,
  TwinGroupMode,
} from '../types/classBalance';

const DEFAULT_POLICY_TEXT =
  '동명이인과 쌍둥이, 지정 갈등 쌍은 반드시 다른 반으로 분리해 주세요. 특수교육대상자 배치 반은 정원을 2명 감축하고, 성비·학력 평균 및 상/중/하 등급 분포·생활지도 합계·리더 수가 반별로 고르게 분산되도록 편성해 주세요. 가능하면 이전 반 친구 최소 2명 이상 같은 반을 유지해 주세요.';

function createDefaultPolicy(): GradePolicy {
  return {
    targetClassCount: 7,
    gradeLabel: '6학년',
    schoolName: '',
    academicYear: 2027,
    naturalPolicyText: DEFAULT_POLICY_TEXT,
    hardConstraints: {
      separateHomonyms: true,
      separatePairs: true,
      reduceCapForSupport: true,
      supportReductionPerStudent: 2,
      maxSupportTier2PerClass: 1,
      maxHighBehaviorPerClass: null,
      minPrevClassmates: 2,
      twinGroupOverrides: {},
      balanceAcademicTiers: true,
      lockedClasses: [],
    },
    softWeights: {
      gender: 85,
      academic: 85,
      behavior: 90,
      leader: 75,
      prevClass: 55,
      friendKeep: 65,
      prevPrevAvoid: 40,
    },
    parsedSummaryLines: [
      '동명이인 전원 다른 반 분리 (Hard)',
      '쌍둥이·갈등 지정 쌍 분리 / 그룹별 합반 오버라이드 지원 (Hard)',
      '특수교육대상자(지원 2단계) 배치 반 정원 2명 감축 (Hard)',
      '성비·학력 평균 및 5단계 등급·생활지도·리더 균등 분산 (Soft)',
      '이전 반 친구 최소 2명 이상 동반 유지 목표 (Soft)',
    ],
  };
}

export interface SwapHistoryEntry {
  planId: string;
  prevAssignments: Record<number, string[]>;
  label: string;
}

export function useClassBalance() {
  const [students, setStudents] = useState<AnonymizedStudent[]>([]);
  const [roster, setRoster] = useState<LocalGradeRoster>({});
  const [homonymGroups, setHomonymGroups] = useState<HomonymGroupSummary[]>([]);
  const [datasetSource, setDatasetSource] = useState<'SAMPLE' | 'CSV' | 'XLSX'>('SAMPLE');
  const [datasetEncoding, setDatasetEncoding] = useState<'UTF-8' | 'EUC-KR'>('UTF-8');
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [zeroPiiConfirmed, setZeroPiiConfirmed] = useState<boolean>(true);

  // 컬럼 매핑 모달 상태
  const [pendingSpreadsheet, setPendingSpreadsheet] = useState<RawSpreadsheetData | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingMapping, setPendingMapping] = useState<ColumnMapping>({});
  const [mappingModalOpen, setMappingModalOpen] = useState<boolean>(false);

  const [policy, setPolicy] = useState<GradePolicy>(createDefaultPolicy);
  const [solverMode, setSolverModeState] = useState<SolverMode>(loadSavedSolverMode);
  const [apiKey, setApiKeyState] = useState<string>(loadSavedApiKey);
  const [apiKeyScope, setApiKeyScopeState] = useState<ApiKeyStorageScope>(loadSavedApiKeyScope);
  const [deepOptimization, setDeepOptimizationState] = useState<boolean>(loadSavedDeepOpt);

  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    numberingMode: 'INTEGRATED',
    transferOutLast: true,
    includeRealNames: true,
  });

  const [plans, setPlans] = useState<GradeAssignmentPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<string>('');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [swapReasonDraft, setSwapReasonDraft] = useState<string>('');

  const [isParsingPolicy, setIsParsingPolicy] = useState<boolean>(false);
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [solverProgress, setSolverProgress] = useState<SolverProgressEvent | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [conflictReasons, setConflictReasons] = useState<string[]>([]);
  const [conflictSuggestions, setConflictSuggestions] = useState<string[]>([]);
  const [lastSwapToast, setLastSwapToast] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<SwapHistoryEntry[]>([]);
  const [snapshots, setSnapshots] = useState<GradeBalanceSnapshot[]>([]);

  const workerRef = useRef<Worker | null>(null);

  const studentMap = useMemo(() => {
    const map = new Map<string, AnonymizedStudent>();
    for (const s of students) map.set(s.anonId, s);
    return map;
  }, [students]);

  const twinGroups = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of students) {
      if (s.twinGroupId) {
        const list = map.get(s.twinGroupId) ?? [];
        list.push(s.anonId);
        map.set(s.twinGroupId, list);
      }
    }
    return Array.from(map.entries()).map(([groupId, memberAnonIds]) => ({
      groupId,
      memberAnonIds,
      mode: (policy.hardConstraints.twinGroupOverrides?.[groupId] ?? 'SEPARATE') as TwinGroupMode,
    }));
  }, [students, policy.hardConstraints.twinGroupOverrides]);

  const activePlan = useMemo(
    () => plans.find((p) => p.planId === activePlanId) ?? plans[0] ?? null,
    [plans, activePlanId]
  );

  const showRealNames = exportOptions.includeRealNames;
  const setShowRealNames = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    setExportOptions((prev) => ({
      ...prev,
      includeRealNames: typeof updater === 'function' ? updater(prev.includeRealNames) : updater,
    }));
  }, []);

  const appendAudit = useCallback(
    (entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) => {
      const full: AuditLogEntry = {
        ...entry,
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      };
      setAuditLogs((prev) => [full, ...prev.slice(0, 199)]);
    },
    []
  );

  // 초기 모의 데이터 로드
  useEffect(() => {
    const sample = loadSampleGradeDataset();
    const initialPolicy = createDefaultPolicy();
    setStudents(sample.students);
    setRoster(sample.roster);
    setHomonymGroups(sample.homonymGroups);
    setDatasetSource('SAMPLE');
    setDatasetEncoding(sample.detectedEncoding);
    setImportWarnings(sample.warnings);

    const solved = solveClassBalanceLocally(sample.students, initialPolicy, {
      iterations: 9000,
      restarts: 2,
    });
    if (solved.feasible && solved.plans.length > 0) {
      setPlans(solved.plans);
      setActivePlanId(solved.plans[0].planId);
    }

    void listSnapshots().then(setSnapshots);

    return () => {
      workerRef.current?.terminate();
    };
  }, []);

  const setSolverMode = useCallback((mode: SolverMode) => {
    setSolverModeState(mode);
    saveSolverMode(mode);
  }, []);

  const updateApiKey = useCallback((key: string, scope: ApiKeyStorageScope = apiKeyScope) => {
    const trimmed = key.trim();
    setApiKeyState(trimmed);
    setApiKeyScopeState(scope);
    saveApiKey(trimmed, scope);
  }, [apiKeyScope]);

  const setDeepOptimization = useCallback((enabled: boolean) => {
    setDeepOptimizationState(enabled);
    saveDeepOpt(enabled);
  }, []);

  const applyImportedResult = useCallback(
    (
      result: ReturnType<typeof buildImportResultFromMappedRows>,
      fileName: string,
      fileType: 'CSV' | 'XLSX'
    ) => {
      setStudents(result.students);
      setRoster(result.roster);
      setHomonymGroups(result.homonymGroups);
      setDatasetSource(fileType);
      setDatasetEncoding(result.detectedEncoding);
      setImportWarnings(result.warnings);
      setZeroPiiConfirmed(false);
      setUndoStack([]);
      setAuditLogs([]);

      const prevClassCount = new Set(result.students.map((s) => s.prevClass)).size;
      const suggestedClasses = Math.max(2, Math.min(20, prevClassCount));
      const nextPolicy: GradePolicy = {
        ...policy,
        targetClassCount: suggestedClasses,
        hardConstraints: {
          ...policy.hardConstraints,
          maxSupportTier2PerClass:
            result.supportTier2Count > 0
              ? Math.ceil(result.supportTier2Count / suggestedClasses)
              : null,
          twinGroupOverrides: {},
        },
      };
      setPolicy(nextPolicy);

      const solved = solveClassBalanceLocally(result.students, nextPolicy, {
        iterations: 9000,
        restarts: 2,
      });
      if (solved.feasible && solved.plans.length > 0) {
        setPlans(solved.plans);
        setActivePlanId(solved.plans[0].planId);
        setConflictReasons([]);
        setConflictSuggestions([]);
        setLastSwapToast(
          `${fileName} (${result.rawCount}명 · ${result.detectedEncoding}) 익명화 완료 · 동명이인 ${result.homonymGroups.length}그룹 검출`
        );
      } else {
        setPlans([]);
        setActivePlanId('');
        setConflictReasons(solved.conflictReasons);
        setConflictSuggestions(solved.suggestions);
      }
    },
    [policy]
  );

  // CSV / XLSX 파일 업로드 (비표준 헤더·XLSX 시트는 컬럼 매핑 모달 오픈)
  const importSpreadsheetFile = useCallback(
    async (file: File, forceOpenMapping = false) => {
      setErrorBanner(null);
      try {
        const raw = await readSpreadsheetFile(file);
        const preset = loadColumnMappingPreset();
        const detected = autoDetectColumnMapping(raw.headers, preset);

        if (
          forceOpenMapping ||
          raw.fileType === 'XLSX' ||
          (!detected.name && !detected.prevNo)
        ) {
          setPendingFile(file);
          setPendingSpreadsheet(raw);
          setPendingMapping(detected);
          setMappingModalOpen(true);
          return true;
        }

        const result = buildImportResultFromMappedRows(raw.rows, detected, raw.detectedEncoding);
        applyImportedResult(result, file.name, raw.fileType);
        return true;
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : '파일을 불러오지 못했습니다.');
        return false;
      }
    },
    [applyImportedResult]
  );

  const changePendingSheet = useCallback(
    async (sheetName: string) => {
      if (!pendingFile) return;
      const raw = await readSpreadsheetFile(pendingFile, sheetName);
      const preset = loadColumnMappingPreset();
      setPendingSpreadsheet(raw);
      setPendingMapping(autoDetectColumnMapping(raw.headers, preset));
    },
    [pendingFile]
  );

  const confirmColumnMapping = useCallback(
    (mapping: ColumnMapping) => {
      if (!pendingSpreadsheet) return;
      try {
        saveColumnMappingPreset(mapping);
        const result = buildImportResultFromMappedRows(
          pendingSpreadsheet.rows,
          mapping,
          pendingSpreadsheet.detectedEncoding
        );
        applyImportedResult(result, pendingSpreadsheet.fileName, pendingSpreadsheet.fileType);
        setMappingModalOpen(false);
        setPendingSpreadsheet(null);
        setPendingFile(null);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : '매핑 적용 중 오류가 발생했습니다.');
      }
    },
    [applyImportedResult, pendingSpreadsheet]
  );

  const resetToSampleData = useCallback(() => {
    const sample = loadSampleGradeDataset();
    const freshPolicy = createDefaultPolicy();
    setStudents(sample.students);
    setRoster(sample.roster);
    setHomonymGroups(sample.homonymGroups);
    setDatasetSource('SAMPLE');
    setDatasetEncoding(sample.detectedEncoding);
    setImportWarnings(sample.warnings);
    setZeroPiiConfirmed(true);
    setPolicy(freshPolicy);
    setUndoStack([]);
    setAuditLogs([]);
    setErrorBanner(null);
    setConflictReasons([]);
    setConflictSuggestions([]);

    const solved = solveClassBalanceLocally(sample.students, freshPolicy, {
      iterations: 9000,
      restarts: 2,
    });
    if (solved.feasible) {
      setPlans(solved.plans);
      setActivePlanId(solved.plans[0]?.planId ?? '');
    }
    setLastSwapToast('210명 · 7개 반 모의 데이터셋으로 초기화했습니다.');
  }, []);

  const reverifyAll = useCallback((nextStudents: AnonymizedStudent[], nextPolicy: GradePolicy) => {
    setPlans((prev) =>
      prev.map((plan) => {
        const verified = verifyClassAssignment(plan.classAssignments, nextStudents, nextPolicy);
        return {
          ...plan,
          hardViolations: verified.hardViolations,
          classStats: verified.classStats,
          metrics: verified.metrics,
        };
      })
    );
  }, []);

  const updatePolicyMeta = useCallback(
    (patch: Partial<Pick<GradePolicy, 'schoolName' | 'gradeLabel' | 'academicYear' | 'naturalPolicyText' | 'targetClassCount'>>) => {
      setPolicy((prev) => {
        const next = { ...prev, ...patch };
        if (patch.targetClassCount !== undefined && patch.targetClassCount !== prev.targetClassCount) {
          setLastSwapToast(`목표 학급 수가 ${patch.targetClassCount}개 반으로 변경되었습니다. [균형 반 편성 실행]을 눌러 재계산하세요.`);
        }
        return next;
      });
    },
    []
  );

  const updateHardConstraints = useCallback(
    (patch: Partial<HardConstraints>) => {
      setPolicy((prev) => {
        const next: GradePolicy = {
          ...prev,
          hardConstraints: { ...prev.hardConstraints, ...patch },
        };
        reverifyAll(students, next);
        return next;
      });
    },
    [reverifyAll, students]
  );

  const toggleLockClass = useCallback((classNo: number) => {
    setPolicy((prev) => {
      const current = new Set(prev.hardConstraints.lockedClasses ?? []);
      const locking = !current.has(classNo);
      if (locking) current.add(classNo);
      else current.delete(classNo);
      setLastSwapToast(locking ? `${classNo}반이 잠금(Freeze)되었습니다. 재최적화 시 보호됩니다.` : `${classNo}반 잠금이 해제되었습니다.`);
      return {
        ...prev,
        hardConstraints: {
          ...prev.hardConstraints,
          lockedClasses: Array.from(current).sort((a, b) => a - b),
        },
      };
    });
  }, []);

  const applyMergedSpreadsheet = useCallback(
    (merged: RawSpreadsheetData) => {
      const preset = loadColumnMappingPreset();
      const detected = autoDetectColumnMapping(merged.headers, preset);
      if (!detected.name && !detected.prevNo) {
        setPendingFile(null);
        setPendingSpreadsheet(merged);
        setPendingMapping(detected);
        setMappingModalOpen(true);
        return;
      }
      const result = buildImportResultFromMappedRows(merged.rows, detected, merged.detectedEncoding);
      applyImportedResult(result, merged.fileName, merged.fileType);
    },
    [applyImportedResult]
  );

  // 2월 말 신규 전입생 1명 최소 영향 자동 배치
  const addTransferInStudent = useCallback(
    (input: { name: string; gender: 'M' | 'F'; academicScore: number; behaviorWeight: 0 | 1 | 2 | 3; supportTier: 0 | 1 | 2; leadFlag: boolean }) => {
      if (!activePlan) return;
      const nextNum = students.length + 1;
      const anonId = `S${String(nextNum).padStart(3, '0')}`;
      const tier: 1 | 2 | 3 | 4 | 5 =
        input.academicScore >= 90 ? 5 : input.academicScore >= 80 ? 4 : input.academicScore >= 70 ? 3 : input.academicScore >= 60 ? 2 : 1;
      const newStudent: AnonymizedStudent = {
        anonId,
        prevClass: 0,
        gender: input.gender,
        academicScore: input.academicScore,
        academicTier: tier,
        behaviorWeight: input.behaviorWeight,
        supportTier: input.supportTier,
        leadFlag: input.leadFlag,
        separateWith: [],
        keepWith: [],
      };
      const res = assignNewTransferIn(activePlan, students, newStudent, policy);
      const nextStudents = [...students, newStudent];
      setStudents(nextStudents);
      setRoster((prev) => ({
        ...prev,
        [anonId]: {
          anonId,
          name: input.name.trim() || `전입생${nextNum}`,
          prevClass: 0,
          prevNo: 0,
          localNote: '신규 전입생',
        },
      }));
      const updated = buildVerifiedPlan({
        ...activePlan,
        classAssignments: res.classAssignments,
        students: nextStudents,
        policy,
      });
      setPlans((prev) => prev.map((p) => (p.planId === activePlan.planId ? updated : p)));
      appendAudit({
        planId: activePlan.planId,
        source: 'MOVE',
        anonIds: [anonId],
        summary: `전입생 ${input.name.trim() || anonId} → 신설 ${res.recommendedClassNo}반 자동 배정`,
        reason: '신규 전입 최소 영향 배치',
      });
      setLastSwapToast(`전입생 ${input.name.trim() || anonId} → ${res.recommendedClassNo}반 추천 배정 (위반 ${res.newViolations}건 · 균형 ${res.newBalanceScore})`);
    },
    [activePlan, appendAudit, policy, students]
  );

  // 전출 확정 학생 제거 + 최소 이동 균형 회복
  const confirmTransferOutStudent = useCallback(
    (anonId: string) => {
      if (!activePlan) return;
      const res = rebalanceAfterTransferOut(activePlan, students, anonId, policy);
      const remaining = students.filter((s) => s.anonId !== anonId);
      setStudents(remaining);
      const updated = buildVerifiedPlan({
        ...activePlan,
        classAssignments: res.classAssignments,
        students: remaining,
        policy,
      });
      setPlans((prev) => prev.map((p) => (p.planId === activePlan.planId ? updated : p)));
      const nm = roster[anonId]?.name ?? anonId;
      appendAudit({
        planId: activePlan.planId,
        source: 'MOVE',
        anonIds: [anonId],
        summary: `전출 확정 제외: ${nm}(${res.removedFromClass}반)${res.movedStudents.length > 0 ? ` · 균형 이동 ${res.movedStudents.length}명` : ''}`,
        reason: '전출 확정 최소 이동 재조정',
      });
      setLastSwapToast(`전출 확정 제외 완료: ${nm} (이동 ${res.movedStudents.length}명 · 균형 ${res.newBalanceScore})`);
    },
    [activePlan, appendAudit, policy, roster, students]
  );

  const setTwinGroupMode = useCallback(
    (groupId: string, mode: TwinGroupMode) => {
      setPolicy((prev) => {
        const next: GradePolicy = {
          ...prev,
          hardConstraints: {
            ...prev.hardConstraints,
            twinGroupOverrides: {
              ...(prev.hardConstraints.twinGroupOverrides ?? {}),
              [groupId]: mode,
            },
          },
        };
        reverifyAll(students, next);
        return next;
      });
      setLastSwapToast(`쌍둥이 ${groupId}: ${mode === 'KEEP' ? '합반 희망' : '분리'} 정책으로 변경되었습니다.`);
    },
    [reverifyAll, students]
  );

  const updateSoftWeights = useCallback(
    (patch: Partial<SoftWeights>) => {
      setPolicy((prev) => {
        const next: GradePolicy = {
          ...prev,
          softWeights: { ...prev.softWeights, ...patch },
        };
        reverifyAll(students, next);
        return next;
      });
    },
    [reverifyAll, students]
  );

  // 개별 학생 제약 편집 (Pin / Exclude / 전출 / 로컬 메모)
  const updateStudentConstraint = useCallback(
    (
      anonId: string,
      patch: {
        pinnedClass?: number | null;
        excludedClasses?: number[];
        transferOut?: boolean;
        localNote?: string;
        constraintReason?: string;
      }
    ) => {
      if (patch.localNote !== undefined || patch.constraintReason !== undefined) {
        setRoster((prev) => ({
          ...prev,
          [anonId]: {
            ...prev[anonId],
            ...(patch.localNote !== undefined ? { localNote: patch.localNote || undefined } : {}),
            ...(patch.constraintReason !== undefined
              ? { constraintReason: patch.constraintReason || undefined }
              : {}),
          },
        }));
      }

      if (
        patch.pinnedClass !== undefined ||
        patch.excludedClasses !== undefined ||
        patch.transferOut !== undefined
      ) {
        setStudents((prev) => {
          const next = prev.map((s) => {
            if (s.anonId !== anonId) return s;
            return {
              ...s,
              ...(patch.pinnedClass !== undefined
                ? { pinnedClass: patch.pinnedClass ?? undefined }
                : {}),
              ...(patch.excludedClasses !== undefined
                ? {
                    excludedClasses:
                      patch.excludedClasses.length > 0 ? patch.excludedClasses : undefined,
                  }
                : {}),
              ...(patch.transferOut !== undefined
                ? { transferOut: patch.transferOut || undefined }
                : {}),
            };
          });
          reverifyAll(next, policy);
          return next;
        });
      }
    },
    [policy, reverifyAll]
  );

  const toggleSeparatePair = useCallback(
    (idA: string, idB: string) => {
      if (idA === idB) return;
      setStudents((prev) => {
        const a = prev.find((s) => s.anonId === idA);
        const already = a?.separateWith.includes(idB) ?? false;
        const next = prev.map((s) => {
          if (s.anonId === idA) {
            return {
              ...s,
              separateWith: already
                ? s.separateWith.filter((x) => x !== idB)
                : [...s.separateWith, idB],
              keepWith: s.keepWith.filter((x) => x !== idB),
            };
          }
          if (s.anonId === idB) {
            return {
              ...s,
              separateWith: already
                ? s.separateWith.filter((x) => x !== idA)
                : [...s.separateWith, idA],
              keepWith: s.keepWith.filter((x) => x !== idA),
            };
          }
          return s;
        });
        reverifyAll(next, policy);
        return next;
      });
    },
    [policy, reverifyAll]
  );

  const toggleKeepPair = useCallback(
    (idA: string, idB: string) => {
      if (idA === idB) return;
      setStudents((prev) => {
        const a = prev.find((s) => s.anonId === idA);
        const already = a?.keepWith.includes(idB) ?? false;
        const next = prev.map((s) => {
          if (s.anonId === idA) {
            return {
              ...s,
              keepWith: already ? s.keepWith.filter((x) => x !== idB) : [...s.keepWith, idB],
              separateWith: s.separateWith.filter((x) => x !== idB),
            };
          }
          if (s.anonId === idB) {
            return {
              ...s,
              keepWith: already ? s.keepWith.filter((x) => x !== idA) : [...s.keepWith, idA],
              separateWith: s.separateWith.filter((x) => x !== idA),
            };
          }
          return s;
        });
        reverifyAll(next, policy);
        return next;
      });
    },
    [policy, reverifyAll]
  );

  // Stage 1: 자연어 원칙 파싱
  const parsePolicyText = useCallback(async () => {
    setErrorBanner(null);
    setIsParsingPolicy(true);
    try {
      if (solverMode === 'GEMINI' && apiKey.trim()) {
        setStatusMessage('Stage 1: Gemini 자연어 편성 원칙 익명 파싱 중...');
        const { parsed } = await parseGradePolicyWithGemini({
          apiKey,
          students,
          roster,
          homonymGroups,
          targetClassCount: policy.targetClassCount,
          naturalPolicyText: policy.naturalPolicyText,
        });
        const nextPolicy: GradePolicy = {
          ...policy,
          hardConstraints: {
            ...policy.hardConstraints,
            separateHomonyms: parsed.separateHomonyms,
            separatePairs: parsed.separatePairs,
            reduceCapForSupport: parsed.reduceCapForSupport,
            supportReductionPerStudent: parsed.supportReductionPerStudent,
            maxSupportTier2PerClass: parsed.maxSupportTier2PerClass,
            maxHighBehaviorPerClass: parsed.maxHighBehaviorPerClass,
            minPrevClassmates: parsed.minPrevClassmates,
            balanceAcademicTiers: parsed.balanceAcademicTiers,
          },
          softWeights: parsed.softWeights,
          parsedSummaryLines: parsed.parsedSummaryLines,
        };
        setPolicy(nextPolicy);
        reverifyAll(students, nextPolicy);
        setLastSwapToast('Gemini Stage 1 원칙 파싱 완료 — 추출된 제약 조건을 확인해 주세요.');
      } else {
        const txt = policy.naturalPolicyText;
        const separateHomonyms =
          !txt.includes('동명이인 허용') && (txt.includes('동명이인') || policy.hardConstraints.separateHomonyms);
        const separatePairs =
          !txt.includes('갈등 허용') &&
          (txt.includes('분리') || txt.includes('쌍둥이') || txt.includes('갈등') || policy.hardConstraints.separatePairs);
        const capMatch = txt.match(/(\d+)\s*명\s*감축/);
        const reduceCapForSupport = capMatch
          ? Number(capMatch[1]) > 0
          : txt.includes('감축') || policy.hardConstraints.reduceCapForSupport;
        const supportReductionPerStudent = capMatch
          ? Math.min(4, Math.max(0, Number(capMatch[1])))
          : policy.hardConstraints.supportReductionPerStudent;
        const friendMatch = txt.match(/친구\s*(?:최소\s*)?(\d+)\s*명/);
        const minPrevClassmates = friendMatch
          ? Math.min(5, Math.max(0, Number(friendMatch[1])))
          : policy.hardConstraints.minPrevClassmates;
        const balanceAcademicTiers = txt.includes('등급') || txt.includes('구간') || policy.hardConstraints.balanceAcademicTiers !== false;

        const nextWeights: SoftWeights = { ...policy.softWeights };
        if (txt.includes('생활지도')) nextWeights.behavior = 95;
        if (txt.includes('성비')) nextWeights.gender = 90;
        if (txt.includes('학력')) nextWeights.academic = 90;
        if (txt.includes('리더')) nextWeights.leader = 85;
        if (txt.includes('친구')) nextWeights.friendKeep = 85;

        const nextPolicy: GradePolicy = {
          ...policy,
          hardConstraints: {
            ...policy.hardConstraints,
            separateHomonyms,
            separatePairs,
            reduceCapForSupport,
            supportReductionPerStudent,
            minPrevClassmates,
            balanceAcademicTiers,
          },
          softWeights: nextWeights,
          parsedSummaryLines: [
            `동명이인 분리: ${separateHomonyms ? '적용 (Hard)' : '미적용'}`,
            `쌍둥이·갈등 지정 쌍 분리: ${separatePairs ? '적용 (Hard)' : '미적용'}`,
            `특수교육 배치 반 정원 감축: ${reduceCapForSupport ? `반당 ${supportReductionPerStudent}명 감축 (Hard)` : '미적용'}`,
            `학력 5단계 등급 분포 균등화: ${balanceAcademicTiers ? '적용' : '미적용'}`,
            `이전 반 친구 최소 유지 목표: ${minPrevClassmates}명 (Soft)`,
          ],
        };
        setPolicy(nextPolicy);
        reverifyAll(students, nextPolicy);
        setLastSwapToast('오프라인 원칙 키워드 분석 완료.');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '원칙 파싱에 실패했습니다.');
    } finally {
      setIsParsingPolicy(false);
      setStatusMessage('');
    }
  }, [apiKey, homonymGroups, policy, reverifyAll, roster, solverMode, students]);

  // Web Worker 취소
  const cancelOptimization = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setIsSolving(false);
    setSolverProgress(null);
    setStatusMessage('');
    setLastSwapToast('최적화 실행을 중단했습니다.');
  }, []);

  // Stage 2: 최적화 실행 (로컬은 Web Worker로 논블로킹 진행!)
  const runOptimization = useCallback(async () => {
    setErrorBanner(null);
    setConflictReasons([]);
    setConflictSuggestions([]);
    setIsSolving(true);
    setSolverProgress(null);

    try {
      if (solverMode === 'GEMINI') {
        if (!apiKey.trim()) {
          throw new Error(
            'Gemini AI 최적화 모드를 사용하려면 상단 [API 키]에서 키를 입력하거나 [오프라인 로컬] 모드로 전환해 주세요.'
          );
        }
        const result = await optimizeClassBalanceWithGemini({
          apiKey,
          students,
          roster,
          policy,
          deepOptimization,
          onProgress: (msg) => setStatusMessage(msg),
        });
        if (!result.feasible) {
          setConflictReasons(result.conflictReasons);
          setConflictSuggestions(result.suggestions);
          return;
        }
        setPlans(result.plans);
        setActivePlanId(result.plans[0].planId);
        setUndoStack([]);
        setLastSwapToast(
          `Gemini 최적화 완료: 후보안 ${result.plans.length}종 (최고 균형 지수 ${Math.max(...result.plans.map((p) => p.metrics.globalBalanceScore))})`
        );
      } else {
        const iterations = deepOptimization ? 26000 : 11000;
        const restarts = deepOptimization ? 4 : 2;
        setStatusMessage('Web Worker에서 다목적 균형 최적화 실행 중...');

        const result = await new Promise<ReturnType<typeof solveClassBalanceLocally>>(
          (resolve, reject) => {
            try {
              const worker = new Worker(
                new URL('../services/solver/solverWorker.ts', import.meta.url),
                { type: 'module' }
              );
              workerRef.current = worker;
              worker.onmessage = (e: MessageEvent<SolverWorkerResponse>) => {
                const msg = e.data;
                if (msg.type === 'PROGRESS') {
                  setSolverProgress(msg.payload);
                  setStatusMessage(
                    `${msg.payload.stageLabel} · ${msg.payload.progressPct}%`
                  );
                } else if (msg.type === 'DONE') {
                  worker.terminate();
                  workerRef.current = null;
                  resolve(msg.payload);
                } else if (msg.type === 'ERROR') {
                  worker.terminate();
                  workerRef.current = null;
                  reject(new Error(msg.message));
                }
              };
              worker.onerror = (err) => {
                worker.terminate();
                workerRef.current = null;
                reject(new Error(err.message || '워커 실행 오류'));
              };
              const req: SolverWorkerRequest = {
                type: 'RUN',
                students,
                policy,
                iterations,
                restarts,
              };
              worker.postMessage(req);
            } catch {
              // 워커 미지원 환경 폴백
              resolve(solveClassBalanceLocally(students, policy, { iterations, restarts }));
            }
          }
        );

        if (!result.feasible) {
          setConflictReasons(result.conflictReasons);
          setConflictSuggestions(result.suggestions);
          return;
        }
        setPlans(result.plans);
        setActivePlanId(result.plans[0].planId);
        setUndoStack([]);
        const zeroCount = result.plans.filter((p) => p.hardViolations.length === 0).length;
        setLastSwapToast(
          `로컬 최적화 완료: 후보안 3종 (위반 0건: ${zeroCount}/3 · 최고 균형 지수 ${Math.max(...result.plans.map((p) => p.metrics.globalBalanceScore))})`
        );
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '최적화 실행 중 오류가 발생했습니다.');
    } finally {
      setIsSolving(false);
      setSolverProgress(null);
      setStatusMessage('');
    }
  }, [apiKey, deepOptimization, policy, roster, solverMode, students]);

  // 현재 활성안 원클릭 자동 수선 (Auto-Repair)
  const autoRepairActivePlan = useCallback(() => {
    if (!activePlan) return;
    const prevAssignments: Record<number, string[]> = {};
    for (const [cStr, ids] of Object.entries(activePlan.classAssignments)) {
      prevAssignments[Number(cStr)] = [...ids];
    }

    const repaired = repairAssignmentLocally(
      activePlan.classAssignments,
      students,
      policy,
      8000
    );
    const updated = buildVerifiedPlan({
      ...activePlan,
      classAssignments: repaired,
      students,
      policy,
    });

    setUndoStack((prev) => [
      ...prev.slice(-39),
      { planId: activePlan.planId, prevAssignments, label: '위반 자동 수선' },
    ]);
    setPlans((prev) => prev.map((p) => (p.planId === activePlan.planId ? updated : p)));
    appendAudit({
      planId: activePlan.planId,
      source: 'AUTO_REPAIR',
      anonIds: [],
      summary: `자동 수선 실행: 위반 ${activePlan.hardViolations.length}건 → ${updated.hardViolations.length}건 (균형 지수 ${updated.metrics.globalBalanceScore})`,
      reason: swapReasonDraft.trim() || '자동 제약 수선',
    });
    setLastSwapToast(
      `자동 수선 완료: 위반 ${activePlan.hardViolations.length}건 → ${updated.hardViolations.length}건 · 균형 지수 ${updated.metrics.globalBalanceScore}`
    );
  }, [activePlan, appendAudit, policy, students, swapReasonDraft]);

  // 두 학생 맞교환
  const swapStudents = useCallback(
    (anonIdA: string, anonIdB: string, source: 'DRAG' | 'CLICK' = 'DRAG') => {
      if (!activePlan || anonIdA === anonIdB) return;
      const assignments = activePlan.classAssignments;
      let classA = -1;
      let classB = -1;
      for (const [cStr, ids] of Object.entries(assignments)) {
        const c = Number(cStr);
        if (ids.includes(anonIdA)) classA = c;
        if (ids.includes(anonIdB)) classB = c;
      }
      if (classA === -1 || classB === -1 || classA === classB) return;

      const prevAssignments: Record<number, string[]> = {};
      const nextAssignments: Record<number, string[]> = {};
      for (const [cStr, ids] of Object.entries(assignments)) {
        const c = Number(cStr);
        prevAssignments[c] = [...ids];
        nextAssignments[c] = [...ids];
      }

      nextAssignments[classA] = nextAssignments[classA].map((id) => (id === anonIdA ? anonIdB : id));
      nextAssignments[classB] = nextAssignments[classB].map((id) => (id === anonIdB ? anonIdA : id));

      const updated = buildVerifiedPlan({
        ...activePlan,
        classAssignments: nextAssignments,
        students,
        policy,
      });

      const aLabel = showRealNames ? roster[anonIdA]?.name ?? anonIdA : anonIdA;
      const bLabel = showRealNames ? roster[anonIdB]?.name ?? anonIdB : anonIdB;
      const summary = `${aLabel}(${classA}반) ↔ ${bLabel}(${classB}반)`;

      setUndoStack((prev) => [
        ...prev.slice(-39),
        { planId: activePlan.planId, prevAssignments, label: summary },
      ]);
      setPlans((prev) => prev.map((p) => (p.planId === activePlan.planId ? updated : p)));
      appendAudit({
        planId: activePlan.planId,
        source,
        anonIds: [anonIdA, anonIdB],
        summary,
        reason: swapReasonDraft.trim() || undefined,
      });

      const deltaV = updated.hardViolations.length - activePlan.hardViolations.length;
      setLastSwapToast(
        deltaV > 0
          ? `⚠️ ${summary} 맞교환 · 새 Hard 위반 ${deltaV}건 발생`
          : `✓ ${summary} 맞교환 · 균형 지수 ${updated.metrics.globalBalanceScore}`
      );
    },
    [activePlan, appendAudit, policy, roster, showRealNames, students, swapReasonDraft]
  );

  const moveStudentToClass = useCallback(
    (anonId: string, targetClassNo: number) => {
      if (!activePlan) return;
      const assignments = activePlan.classAssignments;
      let fromClass = -1;
      for (const [cStr, ids] of Object.entries(assignments)) {
        if (ids.includes(anonId)) {
          fromClass = Number(cStr);
          break;
        }
      }
      if (fromClass === -1 || fromClass === targetClassNo) return;

      const prevAssignments: Record<number, string[]> = {};
      const nextAssignments: Record<number, string[]> = {};
      for (const [cStr, ids] of Object.entries(assignments)) {
        const c = Number(cStr);
        prevAssignments[c] = [...ids];
        nextAssignments[c] = ids.filter((id) => id !== anonId);
      }
      nextAssignments[targetClassNo] = [...(nextAssignments[targetClassNo] ?? []), anonId];

      const updated = buildVerifiedPlan({
        ...activePlan,
        classAssignments: nextAssignments,
        students,
        policy,
      });

      const sLabel = showRealNames ? roster[anonId]?.name ?? anonId : anonId;
      const summary = `${sLabel}: ${fromClass}반 → ${targetClassNo}반`;

      setUndoStack((prev) => [
        ...prev.slice(-39),
        { planId: activePlan.planId, prevAssignments, label: summary },
      ]);
      setPlans((prev) => prev.map((p) => (p.planId === activePlan.planId ? updated : p)));
      appendAudit({
        planId: activePlan.planId,
        source: 'MOVE',
        anonIds: [anonId],
        summary,
        reason: swapReasonDraft.trim() || undefined,
      });
      setLastSwapToast(`${summary} 이동 · 균형 지수 ${updated.metrics.globalBalanceScore}`);
    },
    [activePlan, appendAudit, policy, roster, showRealNames, students, swapReasonDraft]
  );

  const undoLastSwap = useCallback(() => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    const targetPlan = plans.find((p) => p.planId === last.planId);
    if (!targetPlan) return;

    const restored = buildVerifiedPlan({
      ...targetPlan,
      classAssignments: last.prevAssignments,
      students,
      policy,
    });
    setPlans((prev) => prev.map((p) => (p.planId === last.planId ? restored : p)));
    setActivePlanId(last.planId);
    setUndoStack((prev) => prev.slice(0, -1));
    appendAudit({
      planId: last.planId,
      source: 'UNDO',
      anonIds: [],
      summary: `실행 취소: ${last.label}`,
    });
    setLastSwapToast(`실행 취소: ${last.label}`);
  }, [appendAudit, plans, policy, students, undoStack]);

  // IndexedDB 스냅샷
  const buildCurrentSnapshot = useCallback(
    (title: string): GradeBalanceSnapshot => ({
      id: `snap-${Date.now()}`,
      title: title.trim() || `${policy.gradeLabel} 반 편성 (${new Date().toLocaleDateString('ko-KR')})`,
      savedAt: new Date().toISOString(),
      policy,
      students,
      roster,
      homonymGroups,
      plans,
      activePlanId,
      auditLogs,
    }),
    [activePlanId, auditLogs, homonymGroups, plans, policy, roster, students]
  );

  const saveCurrentSnapshot = useCallback(
    async (title: string) => {
      const snapshot = buildCurrentSnapshot(title);
      await saveSnapshot(snapshot);
      const list = await listSnapshots();
      setSnapshots(list);
      setLastSwapToast(`스냅샷 저장 완료: ${snapshot.title}`);
    },
    [buildCurrentSnapshot]
  );

  const restoreSnapshot = useCallback((snap: GradeBalanceSnapshot) => {
    const migratedPolicy: GradePolicy = {
      ...snap.policy,
      hardConstraints: {
        ...snap.policy.hardConstraints,
        twinGroupOverrides: snap.policy.hardConstraints.twinGroupOverrides ?? {},
        balanceAcademicTiers: snap.policy.hardConstraints.balanceAcademicTiers ?? true,
      },
    };
    setPolicy(migratedPolicy);
    setStudents(snap.students);
    setRoster(snap.roster);
    setHomonymGroups(snap.homonymGroups);
    setPlans(snap.plans);
    setActivePlanId(snap.activePlanId);
    setAuditLogs(snap.auditLogs ?? []);
    setUndoStack([]);
    setZeroPiiConfirmed(true);
    setLastSwapToast(`스냅샷 복원 완료: ${snap.title}`);
  }, []);

  const removeSnapshot = useCallback(async (id: string) => {
    await deleteSnapshot(id);
    const list = await listSnapshots();
    setSnapshots(list);
  }, []);

  const exportEncryptedBackup = useCallback(
    async (title: string, password: string): Promise<string> => {
      const snap = buildCurrentSnapshot(title);
      return encryptSnapshotBackup(snap, password);
    },
    [buildCurrentSnapshot]
  );

  const importEncryptedBackup = useCallback(
    async (rawJson: string, password: string) => {
      const snap = await decryptSnapshotBackup(rawJson, password);
      restoreSnapshot(snap);
      await saveSnapshot(snap);
      const list = await listSnapshots();
      setSnapshots(list);
    },
    [restoreSnapshot]
  );

  return {
    students,
    studentMap,
    roster,
    homonymGroups,
    twinGroups,
    datasetSource,
    datasetEncoding,
    importWarnings,
    zeroPiiConfirmed,
    setZeroPiiConfirmed,
    pendingSpreadsheet,
    pendingMapping,
    mappingModalOpen,
    setMappingModalOpen,
    importSpreadsheetFile,
    changePendingSheet,
    confirmColumnMapping,
    policy,
    updatePolicyMeta,
    updateHardConstraints,
    updateSoftWeights,
    setTwinGroupMode,
    toggleLockClass,
    applyMergedSpreadsheet,
    addTransferInStudent,
    confirmTransferOutStudent,
    updateStudentConstraint,
    toggleSeparatePair,
    toggleKeepPair,
    solverMode,
    setSolverMode,
    apiKey,
    apiKeyScope,
    updateApiKey,
    deepOptimization,
    setDeepOptimization,
    exportOptions,
    setExportOptions,
    plans,
    activePlan,
    activePlanId,
    setActivePlanId,
    showRealNames,
    setShowRealNames,
    auditLogs,
    swapReasonDraft,
    setSwapReasonDraft,
    isParsingPolicy,
    isSolving,
    solverProgress,
    cancelOptimization,
    statusMessage,
    errorBanner,
    setErrorBanner,
    conflictReasons,
    conflictSuggestions,
    lastSwapToast,
    setLastSwapToast,
    undoStack,
    undoLastSwap,
    resetToSampleData,
    parsePolicyText,
    runOptimization,
    autoRepairActivePlan,
    swapStudents,
    moveStudentToClass,
    snapshots,
    saveCurrentSnapshot,
    restoreSnapshot,
    removeSnapshot,
    exportEncryptedBackup,
    importEncryptedBackup,
  };
}
