/**
 * @file 实现共享文件缓冲区的加载、草稿更新、保存、外部变更与路径重命名/前缀关闭操作。
 * @implementation 保持多编辑器组共享同一 SharedFileBuffer，避免脏草稿分裂并同步更新所有引用叶节点。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { matchesPathOrPrefix, type RecentlyClosedTabEntry } from '../editor-tabs-store.js';
import type { EditorGroupsState, SharedFileBuffer } from './types.js';
import {
  collapseEmptySplitLeaves,
  listGroupLeaves,
  mapLeaves,
  normalizePathSlashes,
  pruneUnusedBuffers,
  resolveValidActiveGroupId,
} from './tree.js';

export function markBufferLoaded(
  state: EditorGroupsState,
  filePath: string,
  content: string,
  options?: {
    readonly mtimeMs?: number;
    readonly fileSize?: number;
    readonly forceReload?: boolean;
  },
): EditorGroupsState {
  const existing = state.buffers[filePath];
  if (!existing || existing.binary) return state;
  const shouldOverwriteDraft = options?.forceReload || !existing.isDirty;
  const nextDraft = shouldOverwriteDraft ? content : existing.draftContent;
  const nextDirty = nextDraft !== content;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        savedContent: content,
        draftContent: nextDraft,
        mtimeMs: options?.mtimeMs ?? existing.mtimeMs,
        fileSize: options?.fileSize ?? existing.fileSize,
        loaded: true,
        isDirty: nextDirty,
        externalChange: undefined,
      },
    },
  };
}

export function updateBufferStat(
  state: EditorGroupsState,
  filePath: string,
  options: { readonly mtimeMs?: number; readonly fileSize?: number },
): EditorGroupsState {
  const existing = state.buffers[filePath];
  if (!existing || existing.binary) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        mtimeMs: options.mtimeMs ?? existing.mtimeMs,
        fileSize: options.fileSize ?? existing.fileSize,
      },
    },
  };
}

export function updateBufferDraft(
  state: EditorGroupsState,
  filePath: string,
  nextDraft: string,
): EditorGroupsState {
  const existing = state.buffers[filePath];
  if (!existing || existing.binary || existing.draftContent === nextDraft) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        draftContent: nextDraft,
        isDirty: nextDraft !== existing.savedContent,
      },
    },
  };
}

export function markBufferSaved(
  state: EditorGroupsState,
  filePath: string,
  savedContent: string,
  options?: { readonly mtimeMs?: number; readonly fileSize?: number },
): EditorGroupsState {
  const existing = state.buffers[filePath];
  if (!existing || existing.binary) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        savedContent,
        draftContent: savedContent,
        mtimeMs: options?.mtimeMs ?? existing.mtimeMs,
        fileSize: options?.fileSize ?? existing.fileSize,
        loaded: true,
        isDirty: false,
        externalChange: undefined,
      },
    },
  };
}

export function markBufferExternalChange(
  state: EditorGroupsState,
  filePath: string,
  kind: 'modified' | 'deleted',
): EditorGroupsState {
  const existing = state.buffers[filePath];
  if (!existing || existing.externalChange === kind) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: { ...existing, externalChange: kind },
    },
  };
}

export function clearBufferExternalChange(
  state: EditorGroupsState,
  filePath: string,
): EditorGroupsState {
  const existing = state.buffers[filePath];
  if (!existing || existing.externalChange === undefined) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: { ...existing, externalChange: undefined },
    },
  };
}

export function findDirtyBuffersByPrefix(
  state: EditorGroupsState,
  targetPath: string,
): readonly SharedFileBuffer[] {
  return Object.values(state.buffers).filter(
    (buf) => buf.isDirty && matchesPathOrPrefix(buf.path, targetPath),
  );
}

export function getDirtyBuffers(state: EditorGroupsState): readonly SharedFileBuffer[] {
  return Object.values(state.buffers).filter((buf) => buf.isDirty);
}

export function renamePathAcrossGroups(
  state: EditorGroupsState,
  fromPath: string,
  toPath: string,
): EditorGroupsState {
  const normFrom = normalizePathSlashes(fromPath);
  const normTo = normalizePathSlashes(toPath);
  if (!normFrom || !normTo || normFrom === normTo) return state;

  const prefix = `${normFrom}/`;
  const remap = (p: string): string => {
    const norm = normalizePathSlashes(p);
    if (norm === normFrom) return normTo;
    if (norm.startsWith(prefix)) return `${normTo}/${norm.slice(prefix.length)}`;
    return p;
  };

  let changed = false;
  const nextRoot = mapLeaves(state.root, (leaf) => {
    let leafChanged = false;
    const seen = new Set<string>();
    const nextTabs: string[] = [];
    for (const p of leaf.tabs) {
      const nextPath = remap(p);
      if (nextPath !== p) leafChanged = true;
      if (!seen.has(nextPath)) {
        seen.add(nextPath);
        nextTabs.push(nextPath);
      }
    }
    const nextActive = leaf.activePath ? remap(leaf.activePath) : null;
    if (nextActive !== leaf.activePath) leafChanged = true;
    if (!leafChanged) return leaf;
    changed = true;
    return { ...leaf, tabs: nextTabs, activePath: nextActive };
  });

  const nextBuffers: Record<string, SharedFileBuffer> = {};
  for (const [key, buf] of Object.entries(state.buffers)) {
    const nextKey = remap(key);
    if (nextKey !== key) changed = true;
    if (!nextBuffers[nextKey]) {
      nextBuffers[nextKey] = nextKey === key ? buf : { ...buf, path: nextKey };
    }
  }

  let nextRecentlyClosed = state.recentlyClosed;
  if (state.recentlyClosed && state.recentlyClosed.length > 0) {
    const remappedClosed: RecentlyClosedTabEntry[] = [];
    for (const item of state.recentlyClosed) {
      const nextPath = remap(item.path);
      if (nextPath !== item.path) changed = true;
      const prevIdx = remappedClosed.findIndex((existing) => existing.path === nextPath);
      if (prevIdx >= 0) remappedClosed.splice(prevIdx, 1);
      remappedClosed.push(nextPath === item.path ? item : { ...item, path: nextPath });
    }
    nextRecentlyClosed = remappedClosed;
  }

  if (!changed) return state;
  return {
    ...state,
    root: nextRoot,
    buffers: nextBuffers,
    ...(nextRecentlyClosed
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
  };
}

export function closePathsByPrefixAcrossGroups(
  state: EditorGroupsState,
  targetPath: string,
): EditorGroupsState {
  const normTarget = normalizePathSlashes(targetPath);
  if (!normTarget) return state;
  const prevLeaves = listGroupLeaves(state.root);
  let changed = false;

  let nextRoot = mapLeaves(state.root, (leaf) => {
    const firstClosedIdx = leaf.tabs.findIndex((p) => matchesPathOrPrefix(p, normTarget));
    if (firstClosedIdx < 0) return leaf;
    changed = true;
    const nextTabs = leaf.tabs.filter((p) => !matchesPathOrPrefix(p, normTarget));
    let nextActive = leaf.activePath;
    if (nextActive && matchesPathOrPrefix(nextActive, normTarget)) {
      nextActive = nextTabs[firstClosedIdx] ?? nextTabs[firstClosedIdx - 1] ?? null;
    }
    return { ...leaf, tabs: nextTabs, activePath: nextActive };
  });

  const nextRecentlyClosed = state.recentlyClosed
    ? state.recentlyClosed.filter((item) => !matchesPathOrPrefix(item.path, normTarget))
    : undefined;
  const closedPruned =
    Boolean(state.recentlyClosed) &&
    nextRecentlyClosed !== undefined &&
    nextRecentlyClosed.length !== state.recentlyClosed?.length;

  if (!changed && !closedPruned) return state;
  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(nextRoot, state.activeGroupId, prevLeaves);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...(nextRecentlyClosed && nextRecentlyClosed.length > 0
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
  };
}
