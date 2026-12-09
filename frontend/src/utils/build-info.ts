/**
 * @file 读取与格式化前端编译期注入的版本、分支与提交信息。
 * @implementation 读取 Vite define 注入的 __ATELIER_BUILD_INFO__，在未注入的测试或打包环境下提供安全回退，并输出展示与复制文案。
 * @updated 2026-12-09T11:45:00+08:00
 */

export interface BuildInfo {
  readonly version: string;
  readonly branch: string;
  readonly commit: string;
  readonly committedAt: string;
  readonly dirty: boolean;
  readonly builtAt: string;
}

declare const __ATELIER_BUILD_INFO__: BuildInfo | undefined;

const FALLBACK_BUILD_INFO: BuildInfo = {
  version: 'dev',
  branch: 'unknown',
  commit: 'unknown',
  committedAt: '',
  dirty: false,
  builtAt: '',
};

export function getBuildInfo(): BuildInfo {
  if (typeof __ATELIER_BUILD_INFO__ !== 'undefined' && __ATELIER_BUILD_INFO__) {
    return __ATELIER_BUILD_INFO__;
  }
  return FALLBACK_BUILD_INFO;
}

export function formatBuildTime(builtAt: string, locale: string): string {
  if (!builtAt) return '';
  const date = new Date(builtAt);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatBuildVersion(version: string): string {
  return version.startsWith('v') ? version : `v${version}`;
}

export function formatBuildCopyText(
  info: BuildInfo,
  formattedTime = '',
  formattedCommitTime = '',
): string {
  const versionTag = formatBuildVersion(info.version);
  const commitTag = `${info.commit}${info.dirty ? '*' : ''}`;
  const commitPart = formattedCommitTime ? `${commitTag}, ${formattedCommitTime}` : commitTag;
  const core = `${versionTag} (${info.branch} @ ${commitPart})`;
  return formattedTime ? `${core} · ${formattedTime}` : core;
}
