/**
 * @file 提供 Code Explorer IDE 编辑器标签页关闭、批量关闭、重开最近关闭与路径重命名/前缀关闭纯函数。
 * @implementation 批量关闭默认保留脏草稿标签，关闭时记录光标位置到最近关闭栈，重命名与前缀关闭同步维护历史栈。
 * @updated 2026-12-29T23:25:00-08:00
 */

import { openOrActivateTab } from './lifecycle.js';
import {
  type EditorTabEntry,
  type EditorTabsState,
  type RecentlyClosedTabEntry,
  appendRecentlyClosed,
  buildClosedEntry,
  matchesPathOrPrefix,
  normalizeTabPath,
  withRecentlyClosed,
} from './types.js';

export function closeEditorTab(
  state: EditorTabsState,
  filePath: string,
  cursor?: { readonly line: number; readonly column: number },
): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const closingTab = state.tabs[idx];
  const nextTabs = state.tabs.filter((t) => t.path !== filePath);
  let nextActive = state.activePath;
  if (state.activePath === filePath) {
    const replacement = nextTabs[idx] ?? nextTabs[idx - 1] ?? null;
    nextActive = replacement ? replacement.path : null;
  }
  const closedEntry = closingTab ? buildClosedEntry(closingTab, cursor) : null;
  const nextRecentlyClosed = closedEntry
    ? appendRecentlyClosed(state.recentlyClosed, [closedEntry])
    : state.recentlyClosed;
  return withRecentlyClosed(nextTabs, nextActive, nextRecentlyClosed);
}

/**
 * 关闭除指定路径外的所有已保存（非脏）标签页；未保存的脏草稿标签始终保留，避免静默丢改动。
 */
export function closeOtherTabs(state: EditorTabsState, keepPath: string): EditorTabsState {
  const closed: RecentlyClosedTabEntry[] = [];
  const nextTabs = state.tabs.filter((t) => {
    if (t.path === keepPath || t.isDirty) return true;
    const entry = buildClosedEntry(t);
    if (entry) closed.push(entry);
    return false;
  });
  if (nextTabs.length === state.tabs.length) return state;
  const keepStillOpen = nextTabs.some((t) => t.path === keepPath);
  const nextActive = keepStillOpen ? keepPath : (nextTabs[nextTabs.length - 1]?.path ?? null);
  return withRecentlyClosed(
    nextTabs,
    nextActive,
    appendRecentlyClosed(state.recentlyClosed, closed),
  );
}

/**
 * 关闭指定标签页右侧的所有已保存（非脏）标签页；未保存的脏草稿标签始终保留。
 */
export function closeTabsToRight(state: EditorTabsState, anchorPath: string): EditorTabsState {
  const anchorIdx = state.tabs.findIndex((t) => t.path === anchorPath);
  if (anchorIdx < 0 || anchorIdx >= state.tabs.length - 1) return state;
  const closed: RecentlyClosedTabEntry[] = [];
  const nextTabs = state.tabs.filter((t, idx) => {
    if (idx <= anchorIdx || t.isDirty) return true;
    const entry = buildClosedEntry(t);
    if (entry) closed.push(entry);
    return false;
  });
  if (nextTabs.length === state.tabs.length) return state;
  const activeStillOpen = Boolean(
    state.activePath && nextTabs.some((t) => t.path === state.activePath),
  );
  const nextActive = activeStillOpen ? state.activePath : anchorPath;
  return withRecentlyClosed(
    nextTabs,
    nextActive,
    appendRecentlyClosed(state.recentlyClosed, closed),
  );
}

/**
 * 关闭所有已保存（非脏）标签页；未保存的脏草稿标签始终保留。
 */
export function closeCleanTabs(state: EditorTabsState): EditorTabsState {
  const closed: RecentlyClosedTabEntry[] = [];
  const nextTabs = state.tabs.filter((t) => {
    if (t.isDirty) return true;
    const entry = buildClosedEntry(t);
    if (entry) closed.push(entry);
    return false;
  });
  if (nextTabs.length === state.tabs.length) return state;
  const activeStillOpen = Boolean(
    state.activePath && nextTabs.some((t) => t.path === state.activePath),
  );
  const nextActive = activeStillOpen
    ? state.activePath
    : (nextTabs[nextTabs.length - 1]?.path ?? null);
  return withRecentlyClosed(
    nextTabs,
    nextActive,
    appendRecentlyClosed(state.recentlyClosed, closed),
  );
}

export function reopenLastClosedTab(state: EditorTabsState): {
  readonly state: EditorTabsState;
  readonly reopenedPath: string | null;
} {
  const stack = state.recentlyClosed;
  if (!stack || stack.length === 0) {
    return { state, reopenedPath: null };
  }
  const openPaths = new Set(state.tabs.map((t) => t.path));
  const remaining = stack.slice();
  while (remaining.length > 0) {
    const entry = remaining.pop();
    if (!entry || openPaths.has(entry.path)) continue;
    const baseState = withRecentlyClosed(state.tabs, state.activePath, remaining);
    const nextState = openOrActivateTab(baseState, entry.path, entry.line, entry.column);
    return { state: nextState, reopenedPath: entry.path };
  }
  return {
    state: withRecentlyClosed(state.tabs, state.activePath, undefined),
    reopenedPath: null,
  };
}

export function findDirtyTabsByPrefix(
  state: EditorTabsState,
  targetPath: string,
): readonly EditorTabEntry[] {
  return state.tabs.filter((tab) => tab.isDirty && matchesPathOrPrefix(tab.path, targetPath));
}

export function renameTabPath(
  state: EditorTabsState,
  fromPath: string,
  toPath: string,
): EditorTabsState {
  const normFrom = normalizeTabPath(fromPath);
  const normTo = normalizeTabPath(toPath);
  if (!normFrom || !normTo || normFrom === normTo) return state;

  const prefix = `${normFrom}/`;
  const remap = (p: string): string => {
    const norm = normalizeTabPath(p);
    if (norm === normFrom) return normTo;
    if (norm.startsWith(prefix)) return `${normTo}/${norm.slice(prefix.length)}`;
    return p;
  };

  let changed = false;
  const remapped: EditorTabEntry[] = [];
  const seen = new Set<string>();
  for (const tab of state.tabs) {
    const nextPath = remap(tab.path);
    if (nextPath !== tab.path) changed = true;
    if (seen.has(nextPath)) continue;
    seen.add(nextPath);
    remapped.push(nextPath === tab.path ? tab : { ...tab, path: nextPath });
  }

  let nextRecentlyClosed = state.recentlyClosed;
  if (state.recentlyClosed && state.recentlyClosed.length > 0) {
    const remappedClosed: RecentlyClosedTabEntry[] = [];
    for (const item of state.recentlyClosed) {
      const nextPath = remap(item.path);
      if (nextPath !== item.path) changed = true;
      const prevIdx = remappedClosed.findIndex((existing) => existing.path === nextPath);
      if (prevIdx >= 0) {
        remappedClosed.splice(prevIdx, 1);
      }
      remappedClosed.push(nextPath === item.path ? item : { ...item, path: nextPath });
    }
    nextRecentlyClosed = remappedClosed;
  }

  const nextActive = state.activePath ? remap(state.activePath) : null;
  if (nextActive !== state.activePath) changed = true;
  return changed ? withRecentlyClosed(remapped, nextActive, nextRecentlyClosed) : state;
}

export function closeTabsByPrefix(state: EditorTabsState, targetPath: string): EditorTabsState {
  const normTarget = normalizeTabPath(targetPath);
  if (!normTarget) return state;

  const firstClosedIdx = state.tabs.findIndex((t) => matchesPathOrPrefix(t.path, normTarget));
  const nextRecentlyClosed = state.recentlyClosed
    ? state.recentlyClosed.filter((item) => !matchesPathOrPrefix(item.path, normTarget))
    : undefined;
  const closedPruned =
    Boolean(state.recentlyClosed) &&
    nextRecentlyClosed !== undefined &&
    nextRecentlyClosed.length !== state.recentlyClosed?.length;

  if (firstClosedIdx < 0 && !closedPruned) return state;

  const nextTabs =
    firstClosedIdx >= 0
      ? state.tabs.filter((t) => !matchesPathOrPrefix(t.path, normTarget))
      : state.tabs;
  let nextActive = state.activePath;
  if (nextActive && matchesPathOrPrefix(nextActive, normTarget)) {
    const replacement = nextTabs[firstClosedIdx] ?? nextTabs[firstClosedIdx - 1] ?? null;
    nextActive = replacement ? replacement.path : null;
  }
  return withRecentlyClosed(nextTabs, nextActive, nextRecentlyClosed);
}
