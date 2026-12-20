import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Columns3,
  Download,
  FileSpreadsheet,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { generateSampleCsvContent } from '../data/sampleGradeData';
import { triggerTextDownload } from '../services/export/promotionCsvExporter';
import type {
  AnonymizedStudent,
  HomonymGroupSummary,
  LocalGradeRoster,
  TwinGroupMode,
  TwinGroupSummary,
} from '../types/classBalance';

interface GradeImportPanelProps {
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  homonymGroups: HomonymGroupSummary[];
  twinGroups: TwinGroupSummary[];
  datasetSource: 'SAMPLE' | 'CSV' | 'XLSX';
  datasetEncoding: 'UTF-8' | 'EUC-KR';
  warnings: string[];
  zeroPiiConfirmed: boolean;
  onConfirmZeroPii: (confirmed: boolean) => void;
  onUploadFile: (file: File, forceOpenMapping?: boolean) => Promise<boolean>;
  onOpenMultiMerge: () => void;
  onResetSample: () => void;
  onSetTwinGroupMode: (groupId: string, mode: TwinGroupMode) => void;
  showRealNames: boolean;
}

export function GradeImportPanel({
  students,
  roster,
  homonymGroups,
  twinGroups,
  datasetSource,
  datasetEncoding,
  warnings,
  zeroPiiConfirmed,
  onConfirmZeroPii,
  onUploadFile,
  onOpenMultiMerge,
  onResetSample,
  onSetTwinGroupMode,
  showRealNames,
}: GradeImportPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mappingInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const supportTier2Count = students.filter((s) => s.supportTier >= 2).length;
  const supportTier1Count = students.filter((s) => s.supportTier === 1).length;
  const leaderCount = students.filter((s) => s.leadFlag).length;
  const pinnedCount = students.filter((s) => s.pinnedClass !== undefined).length;
  const transferCount = students.filter((s) => s.transferOut).length;
  const sepPairSet = new Set<string>();
  const keepPairSet = new Set<string>();
  for (const s of students) {
    for (const o of s.separateWith) {
      sepPairSet.add(s.anonId < o ? `${s.anonId}|${o}` : `${o}|${s.anonId}`);
    }
    for (const o of s.keepWith) {
      keepPairSet.add(s.anonId < o ? `${s.anonId}|${o}` : `${o}|${s.anonId}`);
    }
  }
  const prevClasses = new Set(students.map((s) => s.prevClass)).size;
  const maleCount = students.filter((s) => s.gender === 'M').length;
  const femaleCount = students.length - maleCount;

  const handleFile = async (file: File | undefined, forceMapping = false) => {
    if (!file) return;
    await onUploadFile(file, forceMapping);
  };

  const handleDownloadTemplate = () => {
    const csv = generateSampleCsvContent();
    triggerTextDownload(csv, 'class-balance_샘플_기초자료_210명.csv', 'text/csv;charset=utf-8');
  };

  const sampleVectorPreview = students.slice(0, 3).map((s) => ({
    anonId: s.anonId,
    prevClass: s.prevClass,
    gender: s.gender,
    academicScore: s.academicScore,
    academicTier: s.academicTier,
    behaviorWeight: s.behaviorWeight,
    supportTier: s.supportTier,
    leadFlag: s.leadFlag,
    ...(s.homonymGroupId ? { homonymGroupId: s.homonymGroupId } : {}),
    ...(s.pinnedClass ? { pinnedClass: s.pinnedClass } : {}),
    ...(s.excludedClasses?.length ? { excludedClasses: s.excludedClasses } : {}),
    separateWith: s.separateWith,
    keepWith: s.keepWith,
  }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* 좌측: CSV/XLSX 업로드 & 기본 통계 */}
      <div className="lg:col-span-5 space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${
            dragOver
              ? 'border-indigo-500 bg-indigo-50'
              : 'border-slate-300 bg-white hover:border-indigo-300'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              void handleFile(e.target.files?.[0], false);
              e.target.value = '';
            }}
          />
          <input
            ref={mappingInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              void handleFile(e.target.files?.[0], true);
              e.target.value = '';
            }}
          />
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <Upload className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">
            기초자료 Excel(.xlsx/.xls) · CSV 업로드
          </h3>
          <p className="mt-1 text-xs text-slate-500 leading-relaxed">
            UTF-8 / EUC-KR 자동 감지 및 엑셀 시트·컬럼 매핑 지원.<br />
            실명은 업로드 즉시 브라우저 메모리에서만 <code>S001~S300</code>으로 분리됩니다.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              엑셀·CSV 선택
            </button>
            <button
              type="button"
              onClick={onOpenMultiMerge}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Layers className="h-3.5 w-3.5" />
              반별 다중 병합
            </button>
            <button
              type="button"
              onClick={() => mappingInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
            >
              <Columns3 className="h-3.5 w-3.5" />
              수동 매핑 열기
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              샘플 CSV
            </button>
            <button
              type="button"
              onClick={onResetSample}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              모의 210명
            </button>
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            지원: 이전반, 번호, 성명, 성별, 학력, 생활지도, 지원, 리더, 쌍둥이, 분리대상, 희망짝, 고정반, 배제반, 전출, 비고
          </p>
        </div>

        {/* 요약 카드 */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Users className="h-4 w-4 text-indigo-600" />
              불러온 기초자료 현황
            </h4>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
              {datasetSource === 'SAMPLE' ? '모의 데이터' : datasetSource} · {datasetEncoding}
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center tabular-nums">
            <div className="rounded-xl bg-slate-50 p-2.5">
              <dt className="text-[11px] text-slate-500">총 학생</dt>
              <dd className="text-base font-bold text-slate-900">{students.length}명</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-2.5">
              <dt className="text-[11px] text-slate-500">이전 학급</dt>
              <dd className="text-base font-bold text-slate-900">{prevClasses}개 반</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-2.5">
              <dt className="text-[11px] text-slate-500">남 / 여</dt>
              <dd className="text-sm font-bold text-slate-900 pt-0.5">
                {maleCount} / {femaleCount}
              </dd>
            </div>
            <div className="rounded-xl bg-amber-50 p-2.5">
              <dt className="text-[11px] text-amber-700">동명이인</dt>
              <dd className="text-base font-bold text-amber-900">{homonymGroups.length}그룹</dd>
            </div>
            <div className="rounded-xl bg-rose-50 p-2.5">
              <dt className="text-[11px] text-rose-700">분리 페어</dt>
              <dd className="text-base font-bold text-rose-900">
                {sepPairSet.size}쌍 <span className="text-[10px] font-normal">(쌍둥이 {twinGroups.length})</span>
              </dd>
            </div>
            <div className="rounded-xl bg-emerald-50 p-2.5">
              <dt className="text-[11px] text-emerald-700">지원대상</dt>
              <dd className="text-sm font-bold text-emerald-900 pt-0.5">
                특{supportTier2Count} · 일{supportTier1Count}
              </dd>
            </div>
          </dl>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
            <span>리더: {leaderCount}명</span>
            <span>고정(Pin): {pinnedCount}명</span>
            <span>전출예정: {transferCount}명</span>
            <span>희망짝: {keepPairSet.size}쌍</span>
          </div>
        </div>

        {warnings.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <div className="font-semibold flex items-center gap-1.5 mb-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              파싱 참고 경고 ({warnings.length}건)
            </div>
            <ul className="list-disc pl-4 space-y-1 max-h-28 overflow-y-auto text-[11px]">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 우측: 동명이인 · 쌍둥이 정책 · Zero-PII 확인 게이트 */}
      <div className="lg:col-span-7 space-y-4">
        {/* 동명이인 검출 리포트 */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold text-slate-900">
              동명이인 자동 검출 리포트 ({homonymGroups.length}그룹)
            </h4>
            <span className="text-[11px] text-slate-500">
              API에는 <code>HOMONYM_xx</code>와 익명 ID만 전송됩니다
            </span>
          </div>
          {homonymGroups.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-4 text-center text-xs text-slate-500">
              검출된 동명이인이 없습니다.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {homonymGroups.map((grp) => (
                <div
                  key={grp.groupId}
                  className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-amber-900">
                      {grp.groupId}
                    </span>
                    <span className="text-[11px] font-medium text-amber-700">
                      {grp.memberAnonIds.length}명 전원 분리
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {grp.memberAnonIds.map((id) => {
                      const entry = roster[id];
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 rounded-lg bg-white border border-amber-200 px-2 py-0.5 text-[11px] text-slate-800"
                        >
                          <code className="font-mono text-amber-800">{id}</code>
                          {showRealNames && entry && <span className="font-medium">{entry.name}</span>}
                          {entry && (
                            <span className="text-slate-400">
                              ({entry.prevClass}-{String(entry.prevNo).padStart(2, '0')})
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 쌍둥이 그룹별 분리/합반 오버라이드 */}
        {twinGroups.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-slate-900">
                쌍둥이 그룹별 배치 정책 ({twinGroups.length}그룹 · 기본 분리)
              </h4>
              <span className="text-[11px] text-slate-500">
                학부모 요청 시 그룹별로 합반 전환 가능
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {twinGroups.map((tg) => (
                <div
                  key={tg.groupId}
                  className="rounded-xl border border-purple-200 bg-purple-50/40 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-purple-900">
                      {tg.groupId}
                    </span>
                    <div className="inline-flex rounded-lg border border-purple-200 bg-white p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => onSetTwinGroupMode(tg.groupId, 'SEPARATE')}
                        className={`rounded-md px-2 py-0.5 font-semibold transition ${
                          tg.mode === 'SEPARATE'
                            ? 'bg-purple-600 text-white'
                            : 'text-purple-700 hover:bg-purple-50'
                        }`}
                      >
                        분리
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetTwinGroupMode(tg.groupId, 'KEEP')}
                        className={`rounded-md px-2 py-0.5 font-semibold transition ${
                          tg.mode === 'KEEP'
                            ? 'bg-indigo-600 text-white'
                            : 'text-indigo-700 hover:bg-indigo-50'
                        }`}
                      >
                        합반 희망
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {tg.memberAnonIds.map((id) => {
                      const entry = roster[id];
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 rounded-lg bg-white border border-purple-200 px-2 py-0.5 text-[11px] text-slate-800"
                        >
                          <code className="font-mono text-purple-800">{id}</code>
                          {showRealNames && entry && <span className="font-medium">{entry.name}</span>}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Zero-PII 확인 게이트 */}
        <div
          className={`rounded-2xl border p-4 transition ${
            zeroPiiConfirmed
              ? 'border-emerald-200 bg-emerald-50/60'
              : 'border-indigo-300 bg-indigo-50/60'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  zeroPiiConfirmed
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-indigo-100 text-indigo-700'
                }`}
              >
                {zeroPiiConfirmed ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
              </div>
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Zero-PII 익명화 게이트 검증
                </h4>
                <p className="text-xs text-slate-600 mt-0.5">
                  실명·메모·고정 사유는 100% 제거되고, 오직 아래의 무식별 벡터만 API에 전달됩니다.
                </p>
              </div>
            </div>
            {zeroPiiConfirmed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0">
                <CheckCircle2 className="h-3.5 w-3.5" />
                확인 완료
              </span>
            )}
          </div>

          <pre className="mt-3 rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-emerald-300 font-mono overflow-x-auto max-h-44">
            {JSON.stringify(sampleVectorPreview, null, 2)}
          </pre>

          <label className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={zeroPiiConfirmed}
              onChange={(e) => onConfirmZeroPii(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            실명·민감 서술 메모가 제거된 무식별 벡터임을 확인했습니다.
          </label>
        </div>
      </div>
    </div>
  );
}
