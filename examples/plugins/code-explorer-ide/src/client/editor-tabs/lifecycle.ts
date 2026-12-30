/**
 * @file 维护 Code Explorer IDE 编辑器标签页的打开、激活、加载、草稿编辑、保存与外部变更生命周期。
 * @implementation 通过不可变状态更新与全局递增 revealSeq 保障异步跳转定位和未保存草稿不被覆盖。
 * @updated 2026-12-29T23:25:00-08:00
 */

import {
  MAX_OPEN_EDITOR_TABS,
  type EditorTabEntry,
  type EditorTabRevealRange,
  type EditorTabRevealTarget,
  type EditorTabsState,
  removePathFromRecentlyClosed,
  withRecentlyClosed,
} from './types.js';

let globalRevealRequestSeq = 0;

function nextRevealRequestId(): number {
  globalRevealRequestSeq += 1;
  return globalRevealRequestSeq;
}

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

  const nextRecentlyClosed = removePathFromRecentlyClosed(state.recentlyClosed, filePath);

  const existingIdx = state.tabs.findIndex((t) => t.path === filePath);
  if (existingIdx >= 0) {
    const existing = state.tabs[existingIdx];
    if (!existing) return state;
    if (
      !normalizedLine &&
      state.activePath === filePath &&
      nextRecentlyClosed === state.recentlyClosed
    ) {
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
    return withRecentlyClosed(nextTabs, filePath, nextRecentlyClosed);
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
  return withRecentlyClosed(nextTabs, filePath, nextRecentlyClosed);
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
