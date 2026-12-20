import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadSampleGradeDataset } from '../data/sampleGradeData';
import {
  optimizeClassBalanceWithGemini,
  parseGradePolicyWithGemini,
} from '../services/gemini/classBalancePipeline';
import { parseGradeCsvFile } from '../services/privacy/gradeAnonymizer';
import { buildVerifiedPlan, verifyClassAssignment } from '../services/solver/balanceVerifier';
import { solveClassBalanceLocally } from '../services/solver/localBalanceSolver';
import {
  deleteSnapshot,
  listSnapshots,
  loadSavedApiKey,
  loadSavedDeepOpt,
  loadSavedSolverMode,
  saveApiKey,
  saveDeepOpt,
  saveSnapshot,
  saveSolverMode,
} from '../services/storage/balanceDb';
import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradeBalanceSnapshot,
  GradePolicy,
  HardConstraints,
  HomonymGroupSummary,
  LocalGradeRoster,
  SoftWeights,
  SolverMode,
} from '../types/classBalance';

const DEFAULT_POLICY_TEXT =
  '동명이인과 쌍둥이, 지정 갈등 쌍은 반드시 다른 반으로 분리해 주세요. 특수교육대상자 배치 반은 정원을 2명 감축하고, 성비·학력 평균·생활지도 합계·리더 수가 반별로 고르게 분산되도록 편성해 주세요. 가능하면 이전 반 친구 최소 2명 이상 같은 반을 유지해 주세요.';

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
    },
    softWeights: {
      gender: 85,
      academic: 85,
      behavior: 90,
      leader: 75,
      prevClass: 55,
      friendKeep: 65,
    },
    parsedSummaryLines: [
      '동명이인 전원 다른 반 분리 (Hard)',
      '쌍둥이·갈등 지정 쌍 전원 분리 (Hard)',
      '특수교육대상자(지원 2단계) 배치 반 정원 2명 감축 (Hard)',
      '성비·학력·생활지도·리더 균등 분산 (Soft)',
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
  const [datasetSource, setDatasetSource] = useState<'SAMPLE' | 'CSV'>('SAMPLE');
  const [datasetEncoding, setDatasetEncoding] = useState<'UTF-8' | 'EUC-KR'>('UTF-8');
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [zeroPiiConfirmed, setZeroPiiConfirmed] = useState<boolean>(true);

  const [policy, setPolicy] = useState<GradePolicy>(createDefaultPolicy);
  const [solverMode, setSolverModeState] = useState<SolverMode>(loadSavedSolverMode);
  const [apiKey, setApiKeyState] = useState<string>(loadSavedApiKey);
  const [deepOptimization, setDeepOptimizationState] = useState<boolean>(loadSavedDeepOpt);

  const [plans, setPlans] = useState<GradeAssignmentPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<string>('');
  const [showRealNames, setShowRealNames] = useState<boolean>(true);

  const [isParsingPolicy, setIsParsingPolicy] = useState<boolean>(false);
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [conflictReasons, setConflictReasons] = useState<string[]>([]);
  const [conflictSuggestions, setConflictSuggestions] = useState<string[]>([]);
  const [lastSwapToast, setLastSwapToast] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<SwapHistoryEntry[]>([]);
  const [snapshots, setSnapshots] = useState<GradeBalanceSnapshot[]>([]);

  const studentMap = useMemo(() => {
    const map = new Map<string, AnonymizedStudent>();
    for (const s of students) map.set(s.anonId, s);
    return map;
  }, [students]);

  const activePlan = useMemo(
    () => plans.find((p) => p.planId === activePlanId) ?? plans[0] ?? null,
    [plans, activePlanId]
  );

  // 초기 모의 데이터 로드 & IndexedDB 스냅샷 목록 불러오기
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
  }, []);

  const setSolverMode = useCallback((mode: SolverMode) => {
    setSolverModeState(mode);
    saveSolverMode(mode);
  }, []);

  const updateApiKey = useCallback((key: string) => {
    const trimmed = key.trim();
    setApiKeyState(trimmed);
    saveApiKey(trimmed);
  }, []);

  const setDeepOptimization = useCallback((enabled: boolean) => {
    setDeepOptimizationState(enabled);
    saveDeepOpt(enabled);
  }, []);

  // CSV 업로드 처리
  const importCsvFile = useCallback(
    async (file: File) => {
      setErrorBanner(null);
      try {
        const result = await parseGradeCsvFile(file);
        setStudents(result.students);
        setRoster(result.roster);
        setHomonymGroups(result.homonymGroups);
        setDatasetSource('CSV');
        setDatasetEncoding(result.detectedEncoding);
        setImportWarnings(result.warnings);
        setZeroPiiConfirmed(false); // 실제 CSV 업로드 시 Zero-PII 확인 게이트 활성화
        setUndoStack([]);

        // 이전 반 개수를 기본 목표 학급 수로 추정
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
          },
        };
        setPolicy(nextPolicy);

        // 즉시 로컬 솔버 실행해 보드 갱신
        const solved = solveClassBalanceLocally(result.students, nextPolicy);
        if (solved.feasible && solved.plans.length > 0) {
          setPlans(solved.plans);
          setActivePlanId(solved.plans[0].planId);
          setConflictReasons([]);
          setConflictSuggestions([]);
          setLastSwapToast(
            `${file.name} (${result.rawCount}명 · ${result.detectedEncoding}) 익명화 완료 · 동명이인 ${result.homonymGroups.length}그룹 자동 검출`
          );
        } else {
          setPlans([]);
          setActivePlanId('');
          setConflictReasons(solved.conflictReasons);
          setConflictSuggestions(solved.suggestions);
        }
        return true;
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'CSV 파일을 불러오지 못했습니다.');
        return false;
      }
    },
    [policy]
  );

  // 모의 데이터 재로드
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

  // 정책 업데이트 (변경 시 현재 활성 후보안들도 즉시 재검산)
  const reverifyPlansWithPolicy = useCallback(
    (nextPolicy: GradePolicy) => {
      setPlans((prev) =>
        prev.map((plan) => {
          const verified = verifyClassAssignment(plan.classAssignments, students, nextPolicy);
          return {
            ...plan,
            hardViolations: verified.hardViolations,
            classStats: verified.classStats,
            metrics: verified.metrics,
          };
        })
      );
    },
    [students]
  );

  const updatePolicyMeta = useCallback(
    (patch: Partial<Pick<GradePolicy, 'schoolName' | 'gradeLabel' | 'academicYear' | 'naturalPolicyText' | 'targetClassCount'>>) => {
      setPolicy((prev) => {
        const next = { ...prev, ...patch };
        if (patch.targetClassCount !== undefined && patch.targetClassCount !== prev.targetClassCount) {
          // 학급 수 변경 시 기존 배정 유효성은 달라지므로 솔버 재실행 안내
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
        reverifyPlansWithPolicy(next);
        return next;
      });
    },
    [reverifyPlansWithPolicy]
  );

  const updateSoftWeights = useCallback(
    (patch: Partial<SoftWeights>) => {
      setPolicy((prev) => {
        const next: GradePolicy = {
          ...prev,
          softWeights: { ...prev.softWeights, ...patch },
        };
        reverifyPlansWithPolicy(next);
        return next;
      });
    },
    [reverifyPlansWithPolicy]
  );

  // Stage 1: 자연어 편성 원칙 파싱 (Gemini API 또는 오프라인 휴리스틱 파서)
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
            separateHomonyms: parsed.separateHomonyms,
            separatePairs: parsed.separatePairs,
            reduceCapForSupport: parsed.reduceCapForSupport,
            supportReductionPerStudent: parsed.supportReductionPerStudent,
            maxSupportTier2PerClass: parsed.maxSupportTier2PerClass,
            maxHighBehaviorPerClass: parsed.maxHighBehaviorPerClass,
            minPrevClassmates: parsed.minPrevClassmates,
          },
          softWeights: parsed.softWeights,
          parsedSummaryLines: parsed.parsedSummaryLines,
        };
        setPolicy(nextPolicy);
        reverifyPlansWithPolicy(nextPolicy);
        setLastSwapToast('Gemini Stage 1 원칙 파싱 완료 — 추출된 제약 조건을 확인해 주세요.');
      } else {
        // 오프라인 규칙 기반 간이 파서
        const txt = policy.naturalPolicyText;
        const separateHomonyms = !txt.includes('동명이인 허용') && (txt.includes('동명이인') || policy.hardConstraints.separateHomonyms);
        const separatePairs = !txt.includes('갈등 허용') && (txt.includes('분리') || txt.includes('쌍둥이') || txt.includes('갈등') || policy.hardConstraints.separatePairs);
        const capMatch = txt.match(/(\d+)\s*명\s*감축/);
        const reduceCapForSupport = capMatch ? Number(capMatch[1]) > 0 : txt.includes('감축') || policy.hardConstraints.reduceCapForSupport;
        const supportReductionPerStudent = capMatch ? Math.min(4, Math.max(0, Number(capMatch[1]))) : policy.hardConstraints.supportReductionPerStudent;
        const friendMatch = txt.match(/친구\s*(?:최소\s*)?(\d+)\s*명/);
        const minPrevClassmates = friendMatch ? Math.min(5, Math.max(0, Number(friendMatch[1]))) : policy.hardConstraints.minPrevClassmates;

        const nextWeights: SoftWeights = { ...policy.softWeights };
        if (txt.includes('생활지도')) nextWeights.behavior = 95;
        if (txt.includes('성비')) nextWeights.gender = 90;
        if (txt.includes('학력')) nextWeights.academic = 90;
        if (txt.includes('리더')) nextWeights.leader = 85;
        if (txt.includes('친구')) nextWeights.friendKeep = 85;

        const summaryLines: string[] = [
          `동명이인 분리: ${separateHomonyms ? '적용 (Hard)' : '미적용'}`,
          `쌍둥이·갈등 지정 쌍 분리: ${separatePairs ? '적용 (Hard)' : '미적용'}`,
          `특수교육 배치 반 정원 감축: ${reduceCapForSupport ? `반당 ${supportReductionPerStudent}명 감축 (Hard)` : '미적용'}`,
          `이전 반 친구 최소 유지 목표: ${minPrevClassmates}명 (Soft)`,
          `오프라인 키워드 분석 완료 (Gemini API 모드 전환 시 정밀 해석 가능)`,
        ];

        const nextPolicy: GradePolicy = {
          ...policy,
          hardConstraints: {
            ...policy.hardConstraints,
            separateHomonyms,
            separatePairs,
            reduceCapForSupport,
            supportReductionPerStudent,
            minPrevClassmates,
          },
          softWeights: nextWeights,
          parsedSummaryLines: summaryLines,
        };
        setPolicy(nextPolicy);
        reverifyPlansWithPolicy(nextPolicy);
        setLastSwapToast('오프라인 원칙 키워드 분석 완료.');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '원칙 파싱에 실패했습니다.');
    } finally {
      setIsParsingPolicy(false);
      setStatusMessage('');
    }
  }, [apiKey, homonymGroups, policy, reverifyPlansWithPolicy, roster, solverMode, students]);

  // Stage 2: 3종 후보안 균형 최적화 실행
  const runOptimization = useCallback(async () => {
    setErrorBanner(null);
    setConflictReasons([]);
    setConflictSuggestions([]);
    setIsSolving(true);

    try {
      if (solverMode === 'GEMINI') {
        if (!apiKey.trim()) {
          throw new Error(
            'Gemini AI 최적화 모드를 사용하려면 먼저 상단 [API 키]에서 Google AI Studio 키를 입력하거나, [오프라인 로컬 모드]로 전환해 주세요.'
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
          `Gemini 최적화 완료: 후보안 ${result.plans.length}종 산출 (최고 균형 지수 ${Math.max(...result.plans.map((p) => p.metrics.globalBalanceScore))})`
        );
      } else {
        setStatusMessage('오프라인 시뮬레이티드 어닐링으로 후보안 A/B/C 탐색 중...');
        // UI 페인트 여유 확보
        await new Promise((r) => setTimeout(r, 30));
        const result = solveClassBalanceLocally(students, policy, {
          iterations: deepOptimization ? 20000 : 10000,
          restarts: deepOptimization ? 4 : 2,
        });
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
          `로컬 최적화 완료: 후보안 3종 산출 (위반 0건: ${zeroCount}/3 · 최고 균형 지수 ${Math.max(...result.plans.map((p) => p.metrics.globalBalanceScore))})`
        );
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : '최적화 실행 중 오류가 발생했습니다. 오프라인 로컬 모드로 전환해 시도할 수 있습니다.'
      );
    } finally {
      setIsSolving(false);
      setStatusMessage('');
    }
  }, [apiKey, deepOptimization, policy, roster, solverMode, students]);

  // 두 학생 맞교환 (실시간 결정론적 재검산)
  const swapStudents = useCallback(
    (anonIdA: string, anonIdB: string) => {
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

      nextAssignments[classA] = nextAssignments[classA].map((id) =>
        id === anonIdA ? anonIdB : id
      );
      nextAssignments[classB] = nextAssignments[classB].map((id) =>
        id === anonIdB ? anonIdA : id
      );

      const updated = buildVerifiedPlan({
        ...activePlan,
        classAssignments: nextAssignments,
        students,
        policy,
      });

      setUndoStack((prev) => [
        ...prev.slice(-39),
        {
          planId: activePlan.planId,
          prevAssignments,
          label: `${anonIdA}(${classA}반) ↔ ${anonIdB}(${classB}반)`,
        },
      ]);
      setPlans((prev) => prev.map((p) => (p.planId === activePlan.planId ? updated : p)));

      const aLabel = showRealNames ? roster[anonIdA]?.name ?? anonIdA : anonIdA;
      const bLabel = showRealNames ? roster[anonIdB]?.name ?? anonIdB : anonIdB;
      const deltaV = updated.hardViolations.length - activePlan.hardViolations.length;
      setLastSwapToast(
        deltaV > 0
          ? `⚠️ ${aLabel}(${classA}반) ↔ ${bLabel}(${classB}반) 맞교환 · 새 Hard 위반 ${deltaV}건 발생`
          : `✓ ${aLabel}(${classA}반) ↔ ${bLabel}(${classB}반) 맞교환 · 균형 지수 ${updated.metrics.globalBalanceScore}`
      );
    },
    [activePlan, policy, roster, showRealNames, students]
  );

  // 학생을 다른 반으로 이동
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

      setUndoStack((prev) => [
        ...prev.slice(-39),
        {
          planId: activePlan.planId,
          prevAssignments,
          label: `${anonId}: ${fromClass}반 → ${targetClassNo}반`,
        },
      ]);
      setPlans((prev) => prev.map((p) => (p.planId === activePlan.planId ? updated : p)));

      const sLabel = showRealNames ? roster[anonId]?.name ?? anonId : anonId;
      setLastSwapToast(
        `${sLabel}: ${fromClass}반 → ${targetClassNo}반 이동 · 균형 지수 ${updated.metrics.globalBalanceScore}`
      );
    },
    [activePlan, policy, roster, showRealNames, students]
  );

  // 실행 취소 (Undo)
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
    setLastSwapToast(`실행 취소: ${last.label}`);
  }, [plans, policy, students, undoStack]);

  // IndexedDB 스냅샷 저장/복원/삭제
  const saveCurrentSnapshot = useCallback(
    async (title: string) => {
      const snapshot: GradeBalanceSnapshot = {
        id: `snap-${Date.now()}`,
        title: title.trim() || `${policy.gradeLabel} 반 편성 (${new Date().toLocaleDateString('ko-KR')})`,
        savedAt: new Date().toISOString(),
        policy,
        students,
        roster,
        homonymGroups,
        plans,
        activePlanId,
      };
      await saveSnapshot(snapshot);
      const list = await listSnapshots();
      setSnapshots(list);
      setLastSwapToast(`스냅샷 저장 완료: ${snapshot.title}`);
    },
    [activePlanId, homonymGroups, plans, policy, roster, students]
  );

  const restoreSnapshot = useCallback((snap: GradeBalanceSnapshot) => {
    setPolicy(snap.policy);
    setStudents(snap.students);
    setRoster(snap.roster);
    setHomonymGroups(snap.homonymGroups);
    setPlans(snap.plans);
    setActivePlanId(snap.activePlanId);
    setUndoStack([]);
    setZeroPiiConfirmed(true);
    setLastSwapToast(`스냅샷 복원 완료: ${snap.title}`);
  }, []);

  const removeSnapshot = useCallback(async (id: string) => {
    await deleteSnapshot(id);
    const list = await listSnapshots();
    setSnapshots(list);
  }, []);

  return {
    students,
    studentMap,
    roster,
    homonymGroups,
    datasetSource,
    datasetEncoding,
    importWarnings,
    zeroPiiConfirmed,
    setZeroPiiConfirmed,
    policy,
    updatePolicyMeta,
    updateHardConstraints,
    updateSoftWeights,
    solverMode,
    setSolverMode,
    apiKey,
    updateApiKey,
    deepOptimization,
    setDeepOptimization,
    plans,
    activePlan,
    activePlanId,
    setActivePlanId,
    showRealNames,
    setShowRealNames,
    isParsingPolicy,
    isSolving,
    statusMessage,
    errorBanner,
    setErrorBanner,
    conflictReasons,
    conflictSuggestions,
    lastSwapToast,
    setLastSwapToast,
    undoStack,
    undoLastSwap,
    importCsvFile,
    resetToSampleData,
    parsePolicyText,
    runOptimization,
    swapStudents,
    moveStudentToClass,
    snapshots,
    saveCurrentSnapshot,
    restoreSnapshot,
    removeSnapshot,
  };
}
