/**
 * @file 定义 Code Explorer IDE 编辑器标签页状态机的核心类型、常量及路径/最近关闭辅助函数。
 * @implementation 集中维护标签条目、状态结构、持久化与批量保存接口，以及跨生命周期与关闭操作复用的纯工具函数。
 * @updated 2026-12-29T23:25:00-08:00
 */

export interface EditorTabRevealTarget {
  readonly requestId: number;
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
}

export const MAX_OPEN_EDITOR_TABS = 24;
export const MAX_RECENTLY_CLOSED_TABS = 20;

export interface EditorTabRevealRange {
  readonly endLine?: number;
  readonly endColumn?: number;
}

export interface RecentlyClosedTabEntry {
  readonly path: string;
  readonly line?: number;
  readonly column?: number;
}

export interface EditorTabEntry {
  readonly path: string;
  readonly savedContent: string;
  readonly draftContent: string;
  readonly mtimeMs?: number;
  readonly fileSize: number;
  readonly loaded: boolean;
  readonly isDirty: boolean;
  readonly externalChange?: 'modified' | 'deleted';
  readonly revealLine?: number;
  readonly revealColumn?: number;
  readonly revealSeq: number;
  readonly revealTarget?: EditorTabRevealTarget;
}

export interface EditorTabsState {
  readonly tabs: readonly EditorTabEntry[];
  readonly activePath: string | null;
  readonly recentlyClosed?: readonly RecentlyClosedTabEntry[];
}

export const EMPTY_EDITOR_TABS_STATE: EditorTabsState = {
  tabs: [],
  activePath: null,
};

export interface PersistedEditorTabs {
  readonly paths: readonly string[];
  readonly activePath: string | null;
}

export interface SaveAllDirtyTabsOptions {
  readonly dirtyPaths: readonly string[];
  readonly startProjectId: string | null;
  readonly getCurrentProjectId: () => string | null;
  readonly getLatestTab: (
    path: string,
  ) => Pick<EditorTabEntry, 'path' | 'isDirty' | 'draftContent'> | undefined;
  readonly isReadOnlyPath: (path: string) => boolean;
  readonly saveTab: (path: string, draftContent: string) => Promise<boolean>;
}

export interface SaveAllDirtyTabsResult {
  readonly abortedByProjectSwitch: boolean;
  readonly savedCount: number;
  readonly failedCount: number;
  readonly firstFailedPath: string | null;
}

export function isTransientExternalTabPath(filePath: string): boolean {
  return filePath.startsWith('@external/');
}

export function normalizeTabPath(raw: string): string {
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

export function matchesPathOrPrefix(candidatePath: string, targetPath: string): boolean {
  const candidate = normalizeTabPath(candidatePath);
  const target = normalizeTabPath(targetPath);
  if (!candidate || !target) return false;
  return candidate === target || candidate.startsWith(`${target}/`);
}

export function withRecentlyClosed(
  tabs: readonly EditorTabEntry[],
  activePath: string | null,
  recentlyClosed: readonly RecentlyClosedTabEntry[] | undefined,
): EditorTabsState {
  return recentlyClosed && recentlyClosed.length > 0
    ? { tabs, activePath, recentlyClosed }
    : { tabs, activePath };
}

export function buildClosedEntry(
  tab: EditorTabEntry,
  cursor?: { readonly line: number; readonly column: number },
): RecentlyClosedTabEntry | null {
  if (isTransientExternalTabPath(tab.path) || tab.externalChange === 'deleted') return null;
  const rawLine = cursor?.line ?? tab.revealTarget?.line ?? tab.revealLine;
  const rawCol = cursor?.column ?? tab.revealTarget?.column ?? tab.revealColumn;
  const line =
    typeof rawLine === 'number' && Number.isFinite(rawLine) && rawLine > 0
      ? Math.trunc(rawLine)
      : undefined;
  const column =
    line !== undefined && typeof rawCol === 'number' && Number.isFinite(rawCol) && rawCol > 0
      ? Math.trunc(rawCol)
      : undefined;
  return {
    path: tab.path,
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
  };
}

export function appendRecentlyClosed(
  existing: readonly RecentlyClosedTabEntry[] | undefined,
  additions: readonly RecentlyClosedTabEntry[],
): readonly RecentlyClosedTabEntry[] | undefined {
  if (additions.length === 0) return existing;
  const next: RecentlyClosedTabEntry[] = existing ? existing.slice() : [];
  for (const entry of additions) {
    const prevIdx = next.findIndex((item) => item.path === entry.path);
    if (prevIdx >= 0) next.splice(prevIdx, 1);
    next.push(entry);
  }
  return next.length > MAX_RECENTLY_CLOSED_TABS
    ? next.slice(next.length - MAX_RECENTLY_CLOSED_TABS)
    : next;
}

export function removePathFromRecentlyClosed(
  existing: readonly RecentlyClosedTabEntry[] | undefined,
  filePath: string,
): readonly RecentlyClosedTabEntry[] | undefined {
  if (!existing || existing.length === 0) return existing;
  if (!existing.some((item) => item.path === filePath)) return existing;
  const filtered = existing.filter((item) => item.path !== filePath);
  return filtered.length > 0 ? filtered : undefined;
}
