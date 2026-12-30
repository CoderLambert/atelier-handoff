/**
 * @file 管理提交详情阅读模式持久化与按提交隔离的已审进度状态。
 * @implementation 使用 try/catch 安全读写 localStorage 中的 single/stream 阅读模式，并提供切换单个文件已审标记的纯函数。
 * @updated 2026-12-29T02:30:00-08:00
 */
export type CommitDetailReadingMode = 'single' | 'stream';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CommitViewedState {
  readonly oid: string;
  readonly viewed: ReadonlySet<string>;
}

export const COMMIT_DETAIL_READING_MODE_KEY = 'atelier.git.commitDetailReadingMode';
export const COMMIT_DETAIL_IGNORE_WHITESPACE_KEY = 'atelier.git.commitDetailIgnoreWhitespace';

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readCommitDetailReadingMode(
  storage: StorageLike | null | undefined = defaultStorage(),
): CommitDetailReadingMode {
  if (!storage) return 'single';
  try {
    const raw = storage.getItem(COMMIT_DETAIL_READING_MODE_KEY);
    return raw === 'stream' ? 'stream' : 'single';
  } catch {
    return 'single';
  }
}

export function writeCommitDetailReadingMode(
  mode: CommitDetailReadingMode,
  storage: StorageLike | null | undefined = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(COMMIT_DETAIL_READING_MODE_KEY, mode);
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

export function readCommitDetailIgnoreWhitespace(
  storage: StorageLike | null | undefined = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(COMMIT_DETAIL_IGNORE_WHITESPACE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeCommitDetailIgnoreWhitespace(
  ignoreWhitespace: boolean,
  storage: StorageLike | null | undefined = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(COMMIT_DETAIL_IGNORE_WHITESPACE_KEY, ignoreWhitespace ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

export function toggleCommitFileViewed(
  state: CommitViewedState,
  commitOid: string,
  fileKey: string,
): CommitViewedState {
  const next = state.oid === commitOid ? new Set(state.viewed) : new Set<string>();
  if (next.has(fileKey)) next.delete(fileKey);
  else next.add(fileKey);
  return { oid: commitOid, viewed: next };
}
