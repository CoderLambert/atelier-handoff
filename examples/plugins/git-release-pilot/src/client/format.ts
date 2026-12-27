/**
 * @file examples/plugins/git-release-pilot/src/client/format.ts
 * @implementation Git Release Pilot 提交类型常量、状态徽章映射与剪贴板/错误格式化。
 * @updated 2026-12-26
 */

import type { CommitTypeKey, GitFileStatus, GitStatusBadgeInfo } from './types';

export const PLUGIN_ID = 'community.git-release-pilot';
export const STYLE_SELECTOR = `style[data-atelier-plugin="${PLUGIN_ID}"]`;

export const COMMIT_TYPES: ReadonlyArray<{
  readonly key: CommitTypeKey;
  readonly label: string;
  readonly desc: string;
}> = [
  { key: 'feat', label: 'feat', desc: 'New feature' },
  { key: 'fix', label: 'fix', desc: 'Bug fix' },
  { key: 'refactor', label: 'refactor', desc: 'Code refactoring' },
  { key: 'docs', label: 'docs', desc: 'Documentation' },
  { key: 'chore', label: 'chore', desc: 'Maintenance / chores' },
];

export const COMMIT_LIMIT_OPTIONS = [10, 20, 30] as const;

export function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message?: unknown }).message ?? err);
  }
  return String(err);
}

export function gitStatusBadge(file: GitFileStatus): GitStatusBadgeInfo {
  const idx = String(file.indexStatus ?? '').trim();
  const wt = String(file.workingTreeStatus ?? '').trim();
  if (idx === '?' || wt === '?') {
    return { code: 'U', label: 'Untracked', toneClass: 'grp-pill-success' };
  }
  if (idx === 'D' || wt === 'D') {
    return { code: 'D', label: 'Deleted', toneClass: 'grp-pill-destructive' };
  }
  if (idx === 'A' || wt === 'A') {
    return { code: 'A', label: 'Added', toneClass: 'grp-pill-success' };
  }
  if (idx === 'R' || wt === 'R') {
    return { code: 'R', label: 'Renamed', toneClass: 'grp-pill-info' };
  }
  return { code: 'M', label: 'Modified', toneClass: 'grp-pill-warning' };
}

export function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error('Clipboard unavailable'));
}
