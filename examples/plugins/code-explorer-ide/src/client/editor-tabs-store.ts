/**
 * @file 维护 Code Explorer IDE 单实例编辑器的多标签页、同名消歧与未保存草稿纯状态机。
 * @implementation 支持按项目隔离打开/切换/关闭标签、批量关闭干净标签（保留脏草稿）、同名文件最短父路径消歧、refreshSeq 防冲刷与最大标签上限淘汰策略。
 * @updated 2026-12-22T20:45:00-08:00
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

let globalRevealRequestSeq = 0;

function nextRevealRequestId(): number {
  globalRevealRequestSeq += 1;
  return globalRevealRequestSeq;
}

export interface EditorTabRevealRange {
  readonly endLine?: number;
  readonly endColumn?: number;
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
}

export const EMPTY_EDITOR_TABS_STATE: EditorTabsState = {
  tabs: [],
  activePath: null,
};

export function getEditorTab(
  state: EditorTabsState,
  filePath: string | null | undefined,
): EditorTabEntry | undefined {
  if (!filePath) return undefined;
  return state.tabs.find((t) => t.path === filePath);
}

export function openOrActivateTab(
  state: EditorTabsState,
  filePath: string,
  revealLine?: number,
  revealColumn?: number,
  range?: EditorTabRevealRange,
): EditorTabsState {
  if (!filePath) return state;
  const normalizedLine =
    typeof revealLine === 'number' && Number.isFinite(revealLine) && revealLine > 0
      ? Math.trunc(revealLine)
      : undefined;
  const normalizedCol =
    typeof revealColumn === 'number' && Number.isFinite(revealColumn) && revealColumn > 0
      ? Math.trunc(revealColumn)
      : 1;
  const normalizedEndLine =
    typeof range?.endLine === 'number' && Number.isFinite(range.endLine) && range.endLine > 0
      ? Math.max(normalizedLine ?? 1, Math.trunc(range.endLine))
      : undefined;
  const normalizedEndCol =
    typeof range?.endColumn === 'number' && Number.isFinite(range.endColumn) && range.endColumn > 0
      ? Math.trunc(range.endColumn)
      : undefined;

  const buildRevealTarget = (): EditorTabRevealTarget | undefined => {
    if (!normalizedLine) return undefined;
    return {
      path: filePath,
      line: normalizedLine,
      column: normalizedCol,
      ...(normalizedEndLine !== undefined ? { endLine: normalizedEndLine } : {}),
      ...(normalizedEndCol !== undefined ? { endColumn: normalizedEndCol } : {}),
      requestId: nextRevealRequestId(),
    };
  };

  const existingIdx = state.tabs.findIndex((t) => t.path === filePath);
  if (existingIdx >= 0) {
    const existing = state.tabs[existingIdx];
    if (!existing) return state;
    if (!normalizedLine && state.activePath === filePath) {
      return state;
    }
    const nextRevealTarget = buildRevealTarget();
    const updated: EditorTabEntry = nextRevealTarget
      ? {
          ...existing,
          revealLine: normalizedLine,
          revealColumn: normalizedCol,
          revealSeq: nextRevealTarget.requestId,
          revealTarget: nextRevealTarget,
        }
      : existing;
    const nextTabs = state.tabs.slice();
    nextTabs[existingIdx] = updated;
    return { tabs: nextTabs, activePath: filePath };
  }

  let nextTabs = state.tabs.slice();
  if (nextTabs.length >= MAX_OPEN_EDITOR_TABS) {
    const evictIdx = nextTabs.findIndex((t) => !t.isDirty && t.path !== state.activePath);
    if (evictIdx >= 0) {
      nextTabs.splice(evictIdx, 1);
    }
  }

  const nextRevealTarget = buildRevealTarget();
  const entry: EditorTabEntry = {
    path: filePath,
    savedContent: '',
    draftContent: '',
    fileSize: 0,
    loaded: false,
    isDirty: false,
    ...(nextRevealTarget
      ? {
          revealLine: normalizedLine,
          revealColumn: normalizedCol,
          revealTarget: nextRevealTarget,
        }
      : {}),
    revealSeq: nextRevealTarget ? nextRevealTarget.requestId : 0,
  };
  nextTabs = [...nextTabs, entry];
  return { tabs: nextTabs, activePath: filePath };
}

export function markTabLoaded(
  state: EditorTabsState,
  filePath: string,
  content: string,
  options?: {
    readonly mtimeMs?: number;
    readonly fileSize?: number;
    readonly forceReload?: boolean;
  },
): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const existing = state.tabs[idx];
  if (!existing) return state;

  const shouldOverwriteDraft = options?.forceReload || !existing.isDirty;
  const nextDraft = shouldOverwriteDraft ? content : existing.draftContent;
  const nextDirty = nextDraft !== content;
  const nextTabs = state.tabs.slice();
  nextTabs[idx] = {
    ...existing,
    savedContent: content,
    draftContent: nextDraft,
    mtimeMs: options?.mtimeMs ?? existing.mtimeMs,
    fileSize: options?.fileSize ?? existing.fileSize,
    loaded: true,
    isDirty: nextDirty,
    externalChange: undefined,
  };
  return { ...state, tabs: nextTabs };
}

export function updateTabStat(
  state: EditorTabsState,
  filePath: string,
  options: { readonly mtimeMs?: number; readonly fileSize?: number },
): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const existing = state.tabs[idx];
  if (!existing) return state;
  const nextTabs = state.tabs.slice();
  nextTabs[idx] = {
    ...existing,
    mtimeMs: options.mtimeMs ?? existing.mtimeMs,
    fileSize: options.fileSize ?? existing.fileSize,
  };
  return { ...state, tabs: nextTabs };
}

export function updateTabDraft(
  state: EditorTabsState,
  filePath: string,
  nextDraft: string,
): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const existing = state.tabs[idx];
  if (!existing || existing.draftContent === nextDraft) return state;
  const nextTabs = state.tabs.slice();
  nextTabs[idx] = {
    ...existing,
    draftContent: nextDraft,
    isDirty: nextDraft !== existing.savedContent,
  };
  return { ...state, tabs: nextTabs };
}

export function markTabSaved(
  state: EditorTabsState,
  filePath: string,
  savedContent: string,
  options?: { readonly mtimeMs?: number; readonly fileSize?: number },
): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const existing = state.tabs[idx];
  if (!existing) return state;
  const nextTabs = state.tabs.slice();
  nextTabs[idx] = {
    ...existing,
    savedContent,
    draftContent: savedContent,
    mtimeMs: options?.mtimeMs ?? existing.mtimeMs,
    fileSize: options?.fileSize ?? existing.fileSize,
    loaded: true,
    isDirty: false,
    externalChange: undefined,
  };
  return { ...state, tabs: nextTabs };
}

export function markTabExternalChange(
  state: EditorTabsState,
  filePath: string,
  kind: 'modified' | 'deleted',
): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const existing = state.tabs[idx];
  if (!existing || existing.externalChange === kind) return state;
  const nextTabs = state.tabs.slice();
  nextTabs[idx] = { ...existing, externalChange: kind };
  return { ...state, tabs: nextTabs };
}

export function clearTabExternalChange(state: EditorTabsState, filePath: string): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const existing = state.tabs[idx];
  if (!existing || existing.externalChange === undefined) return state;
  const nextTabs = state.tabs.slice();
  nextTabs[idx] = { ...existing, externalChange: undefined };
  return { ...state, tabs: nextTabs };
}

export function closeEditorTab(state: EditorTabsState, filePath: string): EditorTabsState {
  const idx = state.tabs.findIndex((t) => t.path === filePath);
  if (idx < 0) return state;
  const nextTabs = state.tabs.filter((t) => t.path !== filePath);
  let nextActive = state.activePath;
  if (state.activePath === filePath) {
    const replacement = nextTabs[idx] ?? nextTabs[idx - 1] ?? null;
    nextActive = replacement ? replacement.path : null;
  }
  return { tabs: nextTabs, activePath: nextActive };
}

/**
 * 关闭除指定路径外的所有已保存（非脏）标签页；未保存的脏草稿标签始终保留，避免静默丢改动。
 */
export function closeOtherTabs(state: EditorTabsState, keepPath: string): EditorTabsState {
  const nextTabs = state.tabs.filter((t) => t.path === keepPath || t.isDirty);
  if (nextTabs.length === state.tabs.length) return state;
  const keepStillOpen = nextTabs.some((t) => t.path === keepPath);
  const nextActive = keepStillOpen ? keepPath : (nextTabs[nextTabs.length - 1]?.path ?? null);
  return { tabs: nextTabs, activePath: nextActive };
}

/**
 * 关闭指定标签页右侧的所有已保存（非脏）标签页；未保存的脏草稿标签始终保留。
 */
export function closeTabsToRight(state: EditorTabsState, anchorPath: string): EditorTabsState {
  const anchorIdx = state.tabs.findIndex((t) => t.path === anchorPath);
  if (anchorIdx < 0 || anchorIdx >= state.tabs.length - 1) return state;
  const nextTabs = state.tabs.filter((t, idx) => idx <= anchorIdx || t.isDirty);
  if (nextTabs.length === state.tabs.length) return state;
  const activeStillOpen = Boolean(
    state.activePath && nextTabs.some((t) => t.path === state.activePath),
  );
  const nextActive = activeStillOpen ? state.activePath : anchorPath;
  return { tabs: nextTabs, activePath: nextActive };
}

/**
 * 关闭所有已保存（非脏）标签页；未保存的脏草稿标签始终保留。
 */
export function closeCleanTabs(state: EditorTabsState): EditorTabsState {
  const nextTabs = state.tabs.filter((t) => t.isDirty);
  if (nextTabs.length === state.tabs.length) return state;
  const activeStillOpen = Boolean(
    state.activePath && nextTabs.some((t) => t.path === state.activePath),
  );
  const nextActive = activeStillOpen
    ? state.activePath
    : (nextTabs[nextTabs.length - 1]?.path ?? null);
  return { tabs: nextTabs, activePath: nextActive };
}

function normalizeTabPath(raw: string): string {
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

export function matchesPathOrPrefix(candidatePath: string, targetPath: string): boolean {
  const candidate = normalizeTabPath(candidatePath);
  const target = normalizeTabPath(targetPath);
  if (!candidate || !target) return false;
  return candidate === target || candidate.startsWith(`${target}/`);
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

  const nextActive = state.activePath ? remap(state.activePath) : null;
  if (nextActive !== state.activePath) changed = true;
  return changed ? { tabs: remapped, activePath: nextActive } : state;
}

export function closeTabsByPrefix(state: EditorTabsState, targetPath: string): EditorTabsState {
  const normTarget = normalizeTabPath(targetPath);
  if (!normTarget) return state;

  const firstClosedIdx = state.tabs.findIndex((t) => matchesPathOrPrefix(t.path, normTarget));
  if (firstClosedIdx < 0) return state;

  const nextTabs = state.tabs.filter((t) => !matchesPathOrPrefix(t.path, normTarget));
  let nextActive = state.activePath;
  if (nextActive && matchesPathOrPrefix(nextActive, normTarget)) {
    const replacement = nextTabs[firstClosedIdx] ?? nextTabs[firstClosedIdx - 1] ?? null;
    nextActive = replacement ? replacement.path : null;
  }
  return { tabs: nextTabs, activePath: nextActive };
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

export interface PersistedEditorTabs {
  readonly paths: readonly string[];
  readonly activePath: string | null;
}

export function isTransientExternalTabPath(filePath: string): boolean {
  return filePath.startsWith('@external/');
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
      : { tabs: current.tabs, activePath: fallbackActive };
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

  return { tabs: capped, activePath };
}
