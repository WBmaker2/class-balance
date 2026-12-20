import JSZip from 'jszip';
import type {
  AnonymizedStudent,
  GradeAssignmentPlan,
  GradePolicy,
  LocalGradeRoster,
} from '../../types/classBalance';
import { buildContainerXml, buildSettingsXml, buildVersionXml } from './templates/containerXml';
import { buildContentHpf } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';
import { buildReportSectionXml } from './templates/reportSectionXml';

export interface BuildBalanceReportHwpxOptions {
  plan: GradeAssignmentPlan;
  students: AnonymizedStudent[];
  roster: LocalGradeRoster;
  policy: GradePolicy;
  includeRealNames?: boolean;
}

/**
 * 교감·교장 결재용 학년말 반 편성 결과 및 균형 검증 보고서 .hwpx 빌더
 * - OWPML 표준 준수: mimetype 최우선 무압축(STORE) 기록
 */
export async function buildBalanceReportHwpx(
  options: BuildBalanceReportHwpxOptions
): Promise<Uint8Array> {
  const { plan, students, roster, policy, includeRealNames = true } = options;
  const now = new Date();
  const createdIso = now.toISOString();
  const generatedDateLabel = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일`;
  const title = `${policy.academicYear}학년도 ${policy.gradeLabel} 진급 반 편성 결과 및 균형 검증 보고서`;

  const zip = new JSZip();

  // 필수: mimetype 무압축(STORE) 최우선 기록
  zip.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', buildContainerXml());
  zip.file('version.xml', buildVersionXml());
  zip.file('settings.xml', buildSettingsXml());
  zip.file('Contents/content.hpf', buildContentHpf(title, createdIso));
  zip.file('Contents/header.xml', buildHeaderXml());
  zip.file(
    'Contents/section0.xml',
    buildReportSectionXml({
      plan,
      students,
      roster,
      policy,
      includeRealNames,
      generatedDateLabel,
    })
  );

  return zip.generateAsync({
    type: 'uint8array',
    mimeType: 'application/hwp+zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export async function downloadBalanceReportHwpx(
  options: BuildBalanceReportHwpxOptions
): Promise<string> {
  const bytes = await buildBalanceReportHwpx(options);
  const safeGrade = options.policy.gradeLabel.replace(/\s+/g, '');
  const safeStrategy = options.plan.strategyKey;
  const filename = `${options.policy.academicYear}_${safeGrade}_반편성보고서_${safeStrategy}.hwpx`;

  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/hwp+zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
