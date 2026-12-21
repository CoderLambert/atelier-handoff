/**
 * @file 维护 Code Explorer IDE 单实例编辑器的多标签页与未保存草稿纯状态机。
 * @implementation 支持按项目隔离打开/切换/关闭标签、保留未保存草稿避免 refreshSeq 冲刷、以及最大标签数上限的干净标签淘汰策略。
 * @updated 2026-12-20T16:38:00-08:00
 */

export const MAX_OPEN_EDITOR_TABS = 24;

export interface EditorTabEntry {
  readonly path: string;
  readonly savedContent: string;
  readonly draftContent: string;
  readonly mtimeMs?: number;
  readonly fileSize: number;
  readonly loaded: boolean;
  readonly isDirty: boolean;
  readonly revealLine?: number;
  readonly revealColumn?: number;
  readonly revealSeq: number;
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

  const existingIdx = state.tabs.findIndex((t) => t.path === filePath);
  if (existingIdx >= 0) {
    const existing = state.tabs[existingIdx];
    if (!existing) return state;
    if (!normalizedLine && state.activePath === filePath) {
      return state;
    }
    const updated: EditorTabEntry = normalizedLine
      ? {
          ...existing,
          revealLine: normalizedLine,
          revealColumn: normalizedCol,
          revealSeq: existing.revealSeq + 1,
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

  const entry: EditorTabEntry = {
    path: filePath,
    savedContent: '',
    draftContent: '',
    fileSize: 0,
    loaded: false,
    isDirty: false,
    ...(normalizedLine ? { revealLine: normalizedLine, revealColumn: normalizedCol } : {}),
    revealSeq: normalizedLine ? 1 : 0,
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
  };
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
