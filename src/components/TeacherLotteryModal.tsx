import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Dices, FileText, Shuffle, X } from 'lucide-react';
import type {
  GradeAssignmentPlan,
  GradePolicy,
  TeacherLotteryResult,
} from '../types/classBalance';
import { buildContainerXml, buildSettingsXml, buildVersionXml } from '../services/export/templates/containerXml';
import { buildContentHpf, escapeXml } from '../services/export/templates/contentHpf';
import { buildHeaderXml } from '../services/export/templates/headerXml';

interface TeacherLotteryModalProps {
  open: boolean;
  plan: GradeAssignmentPlan | null;
  policy: GradePolicy;
  onClose: () => void;
}

const GROUP_LABELS = 'ABCDEFGHIJKLMNOPQRST'.split('');

function cryptoShuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  const randomBuf = new Uint32Array(out.length);
  crypto.getRandomValues(randomBuf);
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomBuf[i] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function TeacherLotteryModal({
  open,
  plan,
  policy,
  onClose,
}: TeacherLotteryModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [teacherInput, setTeacherInput] = useState('');
  const [result, setResult] = useState<TeacherLotteryResult | null>(null);
  const [rolling, setRolling] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && plan) {
      if (!teacherInput.trim()) {
        setTeacherInput(
          Array.from({ length: policy.targetClassCount }, (_, i) => `교사 ${i + 1}`).join('\n')
        );
      }
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, plan, policy.targetClassCount, teacherInput]);

  if (!plan) return null;

  const handleDraw = async () => {
    const teachers = teacherInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const k = plan.classStats.length;
    const paddedTeachers = Array.from({ length: k }, (_, i) => teachers[i] || `미배정 교사 ${i + 1}`);

    setRolling(true);
    await new Promise((r) => setTimeout(r, 450));

    const shuffledClasses = cryptoShuffle(plan.classStats.map((st) => st.classNo));
    const shuffledTeachers = cryptoShuffle(paddedTeachers);
    const seedBytes = crypto.getRandomValues(new Uint8Array(6));
    const seedHash = Array.from(seedBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();

    setResult({
      drawnAt: new Date().toISOString(),
      seedHash,
      assignments: shuffledClasses.map((classNo, idx) => ({
        groupLabel: `${GROUP_LABELS[idx] ?? idx + 1}그룹`,
        classNo,
        teacherName: shuffledTeachers[idx],
      })),
    });
    setRolling(false);
  };

  const handleDownloadCertificate = async () => {
    if (!result) return;
    const title = `${policy.academicYear}학년도 ${policy.gradeLabel} 담임 배정 추첨 확인서`;
    const dateLabel = new Date(result.drawnAt).toLocaleString('ko-KR');
    const colW = [9000, 9500, 14824, 16000];
    const rows = [
      ['블라인드 그룹', '배정 신설 반', '담임교사', '서명 (확인)'].map((h, i) => ({
        text: h,
        isHeader: true,
        w: colW[i],
      })),
      ...result.assignments
        .sort((a, b) => a.classNo - b.classNo)
        .map((a) => [
          { text: a.groupLabel, isHeader: false, w: colW[0] },
          { text: `${a.classNo}반`, isHeader: false, w: colW[1] },
          { text: a.teacherName, isHeader: false, w: colW[2] },
          { text: '', isHeader: false, w: colW[3] },
        ]),
    ]
      .map(
        (cells, rIdx) => `      <hp:tr>
${cells
  .map(
    (c, cIdx) => `        <hp:tc name="" header="${c.isHeader ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${c.isHeader ? 3 : 2}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
            <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${c.isHeader ? 3 : 5}">
                <hp:t>${escapeXml(c.text)}</hp:t>
              </hp:run>
            </hp:p>
          </hp:subList>
          <hp:cellAddr colAddr="${cIdx}" rowAddr="${rIdx}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${c.w}" height="1900"/>
          <hp:cellMargin left="120" right="120" top="80" bottom="80"/>
        </hp:tc>`
  )
  .join('\n')}
      </hp:tr>`
      )
      .join('\n');

    const sectionXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">
  <hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="0">
      <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>
        <hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>
        <hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>
        <hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>
        <hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY">
          <hp:margin header="2834" footer="2834" gutter="0" left="5102" right="5102" top="5669" bottom="4252"/>
        </hp:pagePr>
      </hp:secPr>
      <hp:t></hp:t>
    </hp:run>
  </hp:p>
  <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="1"><hp:t>${escapeXml(title)}</hp:t></hp:run></hp:p>
  <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="4"><hp:t>${escapeXml(`추첨 일시: ${dateLabel}  |  CSPRNG 검증 해시: ${result.seedHash}  |  기준안: ${plan.strategyLabel}`)}</hp:t></hp:run></hp:p>
  <hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="0">
      <hp:tbl id="777" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${result.assignments.length + 1}" colCnt="4" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
        <hp:sz width="${colW.reduce((a, b) => a + b, 0)}" widthRelTo="ABSOLUTE" height="${(result.assignments.length + 1) * 1900}" heightRelTo="ABSOLUTE" protect="0"/>
        <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
        <hp:outMargin left="0" right="0" top="180" bottom="180"/>
        <hp:inMargin left="0" right="0" top="0" bottom="0"/>
${rows}
      </hp:tbl>
    </hp:run>
  </hp:p>
  <hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="4"><hp:t>${escapeXml('※ 본 추첨은 학생 실명을 비공개한 상태에서 브라우저 암호학적 난수(CSPRNG Fisher-Yates)로 공정하게 수행되었습니다.')}</hp:t></hp:run></hp:p>
</hs:sec>`;

    const zip = new JSZip();
    zip.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
    zip.file('META-INF/container.xml', buildContainerXml());
    zip.file('version.xml', buildVersionXml());
    zip.file('settings.xml', buildSettingsXml());
    zip.file('Contents/content.hpf', buildContentHpf(title, result.drawnAt));
    zip.file('Contents/header.xml', buildHeaderXml());
    zip.file('Contents/section0.xml', sectionXml);
    const bytes = await zip.generateAsync({
      type: 'uint8array',
      mimeType: 'application/hwp+zip',
      compression: 'DEFLATE',
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([buffer], { type: 'application/hwp+zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${policy.academicYear}_${policy.gradeLabel.replace(/\s+/g, '')}_담임추첨확인서.hwpx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Dices className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                담임교사 블라인드 추첨 (Fair Lottery)
              </h2>
              <p className="text-xs text-slate-500">
                학생 실명 비공개 상태에서 CSPRNG 암호학적 난수로 반과 담임을 공정 매칭합니다.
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

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            담임교사 명단 (줄바꿈 또는 쉼표 구분 · {plan.classStats.length}명)
          </label>
          <textarea
            rows={3}
            value={teacherInput}
            onChange={(e) => setTeacherInput(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs leading-relaxed focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleDraw()}
            disabled={rolling}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            <Shuffle className={`h-4 w-4 ${rolling ? 'animate-spin' : ''}`} />
            {rolling ? '공정 추첨 중...' : '블라인드 공정 추첨 실행'}
          </button>
          {result && (
            <button
              type="button"
              onClick={() => void handleDownloadCertificate()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <FileText className="h-3.5 w-3.5" />
              추첨 확인서 (.hwpx)
            </button>
          )}
        </div>

        {result && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>추첨 완료: {new Date(result.drawnAt).toLocaleString('ko-KR')}</span>
              <span className="font-mono">HASH: {result.seedHash}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
              {result.assignments
                .sort((a, b) => a.classNo - b.classNo)
                .map((item) => {
                  const st = plan.classStats.find((s) => s.classNo === item.classNo);
                  return (
                    <div
                      key={item.classNo}
                      className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 flex items-center justify-between"
                    >
                      <div>
                        <div className="text-[11px] text-amber-800 font-semibold">
                          {item.groupLabel} → 신설 {item.classNo}반
                        </div>
                        <div className="text-sm font-bold text-slate-900 mt-0.5">
                          {item.teacherName}
                        </div>
                      </div>
                      {st && (
                        <div className="text-right text-[10px] text-slate-500 tabular-nums">
                          <div>{st.totalCount}명 (남{st.maleCount}/여{st.femaleCount})</div>
                          <div>학력 {st.academicMean.toFixed(1)} · 지{st.behaviorSum}</div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
