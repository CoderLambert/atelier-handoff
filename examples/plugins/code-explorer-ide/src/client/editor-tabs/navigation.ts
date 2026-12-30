/**
 * @file 提供 Code Explorer IDE 编辑器标签页切换、同名消歧、持久化序列化/恢复及批量保存执行器。
 * @implementation 支持环形与索引切换、最短父目录消歧、排除临时外部路径的持久化合并，以及带项目切换中止检查的顺序保存。
 * @updated 2026-12-29T23:25:00-08:00
 */

import {
  MAX_OPEN_EDITOR_TABS,
  type EditorTabEntry,
  type EditorTabsState,
  type PersistedEditorTabs,
  type SaveAllDirtyTabsOptions,
  type SaveAllDirtyTabsResult,
  isTransientExternalTabPath,
  withRecentlyClosed,
} from './types.js';

export function cycleEditorTab(
  state: EditorTabsState,
  direction: 'next' | 'prev',
): EditorTabsState {
  if (state.tabs.length <= 1) return state;
  const activeIdx = state.activePath
    ? state.tabs.findIndex((t) => t.path === state.activePath)
    : -1;
  const nextIdx =
    activeIdx < 0
      ? direction === 'next'
        ? 0
        : state.tabs.length - 1
      : (activeIdx + (direction === 'next' ? 1 : -1) + state.tabs.length) % state.tabs.length;
  const target = state.tabs[nextIdx];
  if (!target || target.path === state.activePath) return state;
  return withRecentlyClosed(state.tabs, target.path, state.recentlyClosed);
}

export function activateTabByIndex(state: EditorTabsState, oneBasedIndex: number): EditorTabsState {
  if (!Number.isInteger(oneBasedIndex) || oneBasedIndex < 1) return state;
  const target = state.tabs[oneBasedIndex - 1];
  if (!target || target.path === state.activePath) return state;
  return withRecentlyClosed(state.tabs, target.path, state.recentlyClosed);
}

/**
 * 为多个同名文件标签计算最短可区分的父目录消歧后缀（例如 `client` vs `sidebar`）。
 * 仅当存在两个及以上标签共享相同 basename 时才返回消歧标签。
 */
export function computeTabDisambiguation(paths: readonly string[]): ReadonlyMap<string, string> {
  const byBase = new Map<string, string[]>();
  for (const p of paths) {
    const normalized = p.replace(/\\/g, '/');
    const parts = normalized.split('/').filter(Boolean);
    const base = parts[parts.length - 1] ?? normalized;
    const list = byBase.get(base) ?? [];
    list.push(p);
    byBase.set(base, list);
  }

  const result = new Map<string, string>();
  for (const group of byBase.values()) {
    if (group.length < 2) continue;
    const dirSegmentsByPath = group.map((p) => {
      const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
      return { path: p, dirs: parts.slice(0, -1) };
    });

    for (const item of dirSegmentsByPath) {
      if (item.dirs.length === 0) continue;
      let chosen = item.dirs[item.dirs.length - 1] ?? '';
      for (let depth = 1; depth <= item.dirs.length; depth += 1) {
        const candidate = item.dirs.slice(item.dirs.length - depth).join('/');
        const collides = dirSegmentsByPath.some(
          (other) =>
            other.path !== item.path &&
            other.dirs.slice(Math.max(0, other.dirs.length - depth)).join('/') === candidate,
        );
        chosen = candidate;
        if (!collides) break;
      }
      if (chosen) {
        result.set(item.path, chosen);
      }
    }
  }
  return result;
}

export function serializeEditorTabs(state: EditorTabsState): PersistedEditorTabs {
  const paths = state.tabs
    .map((tab) => tab.path)
    .filter((tabPath) => !isTransientExternalTabPath(tabPath))
    .slice(0, MAX_OPEN_EDITOR_TABS);
  const activePath =
    state.activePath && paths.includes(state.activePath)
      ? state.activePath
      : (paths[paths.length - 1] ?? null);
  return { paths, activePath };
}

export function editorTabsPersistenceKey(state: EditorTabsState): string {
  const persisted = serializeEditorTabs(state);
  return JSON.stringify(persisted);
}

export function parsePersistedEditorTabs(raw: unknown): PersistedEditorTabs | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { readonly paths?: unknown; readonly activePath?: unknown };
  if (!Array.isArray(candidate.paths)) return null;

  const paths: string[] = [];
  const seen = new Set<string>();
  for (const item of candidate.paths) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || isTransientExternalTabPath(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    paths.push(trimmed);
    if (paths.length >= MAX_OPEN_EDITOR_TABS) break;
  }

  const rawActive = typeof candidate.activePath === 'string' ? candidate.activePath.trim() : '';
  const activePath =
    rawActive && paths.includes(rawActive) ? rawActive : (paths[paths.length - 1] ?? null);

  return { paths, activePath };
}

/**
 * 将持久化的标签列表合并回内存状态：
 * - 若当前尚无打开标签，则完整恢复持久化顺序与 activePath（loaded=false，待激活时按需加载磁盘内容）；
 * - 若异步恢复完成前用户已手动打开新标签，则保留现有标签与焦点，将未打开的持久化标签前置合并，避免覆盖用户操作。
 */
export function hydrateEditorTabs(
  current: EditorTabsState,
  persisted: PersistedEditorTabs,
): EditorTabsState {
  if (persisted.paths.length === 0) return current;

  const existingByPath = new Map<string, EditorTabEntry>();
  for (const tab of current.tabs) {
    existingByPath.set(tab.path, tab);
  }

  const restoredPrefix: EditorTabEntry[] = [];
  const added = new Set<string>();
  for (const p of persisted.paths) {
    if (added.has(p) || existingByPath.has(p)) continue;
    added.add(p);
    restoredPrefix.push({
      path: p,
      savedContent: '',
      draftContent: '',
      fileSize: 0,
      loaded: false,
      isDirty: false,
      revealSeq: 0,
    });
  }

  if (restoredPrefix.length === 0) {
    if (current.activePath) return current;
    const fallbackActive =
      persisted.activePath && existingByPath.has(persisted.activePath)
        ? persisted.activePath
        : (current.tabs[current.tabs.length - 1]?.path ?? null);
    return fallbackActive === current.activePath
      ? current
      : withRecentlyClosed(current.tabs, fallbackActive, current.recentlyClosed);
  }

  const combined = [...restoredPrefix, ...current.tabs];
  const capped =
    combined.length <= MAX_OPEN_EDITOR_TABS
      ? combined
      : combined.slice(combined.length - MAX_OPEN_EDITOR_TABS);

  const activePath =
    current.activePath && capped.some((t) => t.path === current.activePath)
      ? current.activePath
      : persisted.activePath && capped.some((t) => t.path === persisted.activePath)
        ? persisted.activePath
        : (capped[capped.length - 1]?.path ?? null);

  const openSet = new Set(capped.map((t) => t.path));
  const nextRecentlyClosed = current.recentlyClosed?.filter((item) => !openSet.has(item.path));

  return withRecentlyClosed(capped, activePath, nextRecentlyClosed);
}

export async function runSaveAllDirtyTabs(
  options: SaveAllDirtyTabsOptions,
): Promise<SaveAllDirtyTabsResult> {
  let savedCount = 0;
  let failedCount = 0;
  let firstFailedPath: string | null = null;

  for (const targetPath of options.dirtyPaths) {
    if (options.getCurrentProjectId() !== options.startProjectId) {
      return { abortedByProjectSwitch: true, savedCount, failedCount, firstFailedPath };
    }
    const latestTab = options.getLatestTab(targetPath);
    if (!latestTab || !latestTab.isDirty || options.isReadOnlyPath(latestTab.path)) {
      continue;
    }
    const ok = await options.saveTab(latestTab.path, latestTab.draftContent);
    if (ok) {
      savedCount += 1;
    } else {
      failedCount += 1;
      if (!firstFailedPath) firstFailedPath = latestTab.path;
    }
    if (options.getCurrentProjectId() !== options.startProjectId) {
      return { abortedByProjectSwitch: true, savedCount, failedCount, firstFailedPath };
    }
  }

  return {
    abortedByProjectSwitch: options.getCurrentProjectId() !== options.startProjectId,
    savedCount,
    failedCount,
    firstFailedPath,
  };
}
