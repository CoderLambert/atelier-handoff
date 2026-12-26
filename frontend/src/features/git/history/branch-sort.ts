/**
 * @file 提供 Git 分支列表排序、偏好持久化与远端分支本地目标名推导纯函数。
 * @implementation 支持按最近提交时间倒序与按名称不区分大小写排序，默认按时间排序并持久化到 localStorage。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import type { GitBranch } from '@shared/git/git-workbench';

export type BranchSortMode = 'time' | 'name';

const STORAGE_KEY = STORAGE_KEYS.gitBranchSort;

export function readBranchSortMode(): BranchSortMode {
  if (typeof window === 'undefined') return 'time';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === 'name' ? 'name' : 'time';
  } catch {
    return 'time';
  }
}

export function writeBranchSortMode(mode: BranchSortMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // 忽略隐私模式或配额异常
  }
}

function parseTimestamp(iso?: string): number {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? Number.NEGATIVE_INFINITY : ts;
}

function compareBranchNames(a: GitBranch, b: GitBranch): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

export function sortBranches(branches: readonly GitBranch[], mode: BranchSortMode): GitBranch[] {
  const copy = [...branches];
  if (mode === 'name') {
    return copy.sort(compareBranchNames);
  }
  return copy.sort((a, b) => {
    const diff = parseTimestamp(b.committedAt) - parseTimestamp(a.committedAt);
    if (diff !== 0) return diff;
    return compareBranchNames(a, b);
  });
}

export function resolveRemoteCheckoutTarget(remoteBranchName: string): string {
  const slashIndex = remoteBranchName.indexOf('/');
  if (slashIndex <= 0 || slashIndex === remoteBranchName.length - 1) {
    return remoteBranchName;
  }
  return remoteBranchName.slice(slashIndex + 1);
}
