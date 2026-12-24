/**
 * @file 维护 Code Explorer IDE 的递归分屏编辑器组树（左右/上下任意嵌套）与共享文件缓冲区纯状态机。
 * @implementation 参照 VS Code SerializableGrid 与 EditorGroupModel 架构：叶节点持有局部标签列表与激活路径，分支节点持有方向与百分比权重，多组共享单一 SharedFileBuffer 避免脏草稿分裂，并支持从旧版 v1 扁平标签持久化平滑迁移。
 * @updated 2026-12-23T20:18:00-08:00
 */
import {
  isTransientExternalTabPath,
  matchesPathOrPrefix,
  MAX_OPEN_EDITOR_TABS,
  MAX_RECENTLY_CLOSED_TABS,
  parsePersistedEditorTabs,
  type EditorTabEntry,
  type EditorTabRevealRange,
  type EditorTabRevealTarget,
  type RecentlyClosedTabEntry,
} from './editor-tabs-store';

export type SplitOrientation = 'horizontal' | 'vertical';

export const MAX_EDITOR_GROUPS = 8;
export const DEFAULT_GROUP_ID = 'group-1';

let groupRevealRequestSeq = 0;

function nextGroupRevealRequestId(): number {
  groupRevealRequestSeq += 1;
  return groupRevealRequestSeq;
}

export interface SharedFileBuffer {
  readonly path: string;
  readonly savedContent: string;
  readonly draftContent: string;
  readonly mtimeMs?: number;
  readonly fileSize: number;
  readonly loaded: boolean;
  readonly isDirty: boolean;
  readonly externalChange?: 'modified' | 'deleted';
}

export interface EditorGroupLeaf {
  readonly kind: 'leaf';
  readonly id: string;
  readonly tabs: readonly string[];
  readonly activePath: string | null;
  readonly revealByPath?: Readonly<Record<string, EditorTabRevealTarget>>;
}

export interface EditorGroupBranch {
  readonly kind: 'branch';
  readonly id: string;
  readonly orientation: SplitOrientation;
  readonly sizes: readonly number[];
  readonly children: readonly EditorGroupNode[];
}

export type EditorGroupNode = EditorGroupLeaf | EditorGroupBranch;

export interface EditorGroupsState {
  readonly root: EditorGroupNode;
  readonly activeGroupId: string;
  readonly buffers: Readonly<Record<string, SharedFileBuffer>>;
  readonly recentlyClosed?: readonly RecentlyClosedTabEntry[];
  readonly nextGroupSeq: number;
  readonly nextBranchSeq: number;
}

export function createEmptyBuffer(filePath: string): SharedFileBuffer {
  return {
    path: filePath,
    savedContent: '',
    draftContent: '',
    fileSize: 0,
    loaded: false,
    isDirty: false,
  };
}

export function createEmptyEditorGroupsState(): EditorGroupsState {
  return {
    root: {
      kind: 'leaf',
      id: DEFAULT_GROUP_ID,
      tabs: [],
      activePath: null,
    },
    activeGroupId: DEFAULT_GROUP_ID,
    buffers: {},
    nextGroupSeq: 2,
    nextBranchSeq: 1,
  };
}

export function listGroupLeaves(node: EditorGroupNode): EditorGroupLeaf[] {
  if (node.kind === 'leaf') return [node];
  const leaves: EditorGroupLeaf[] = [];
  for (const child of node.children) {
    leaves.push(...listGroupLeaves(child));
  }
  return leaves;
}

export function findGroupLeaf(node: EditorGroupNode, groupId: string): EditorGroupLeaf | undefined {
  if (node.kind === 'leaf') {
    return node.id === groupId ? node : undefined;
  }
  for (const child of node.children) {
    const found = findGroupLeaf(child, groupId);
    if (found) return found;
  }
  return undefined;
}

export function getActiveGroup(state: EditorGroupsState): EditorGroupLeaf {
  const found = findGroupLeaf(state.root, state.activeGroupId);
  if (found) return found;
  const leaves = listGroupLeaves(state.root);
  return (
    leaves[0] ?? {
      kind: 'leaf',
      id: DEFAULT_GROUP_ID,
      tabs: [],
      activePath: null,
    }
  );
}

export function isSplitLayout(state: EditorGroupsState): boolean {
  return state.root.kind === 'branch';
}

export function getAllOpenPaths(state: EditorGroupsState): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const leaf of listGroupLeaves(state.root)) {
    for (const tabPath of leaf.tabs) {
      if (!seen.has(tabPath)) {
        seen.add(tabPath);
        ordered.push(tabPath);
      }
    }
  }
  return ordered;
}

export function getGroupTabEntries(
  state: EditorGroupsState,
  group: EditorGroupLeaf,
): readonly EditorTabEntry[] {
  return group.tabs.map((tabPath) => {
    const buf = state.buffers[tabPath] ?? createEmptyBuffer(tabPath);
    const revealTarget = group.revealByPath?.[tabPath];
    return {
      path: tabPath,
      savedContent: buf.savedContent,
      draftContent: buf.draftContent,
      mtimeMs: buf.mtimeMs,
      fileSize: buf.fileSize,
      loaded: buf.loaded,
      isDirty: buf.isDirty,
      externalChange: buf.externalChange,
      ...(revealTarget
        ? {
            revealLine: revealTarget.line,
            revealColumn: revealTarget.column,
            revealTarget,
            revealSeq: revealTarget.requestId,
          }
        : { revealSeq: 0 }),
    };
  });
}

function normalizeSizes(sizes: readonly number[], count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [100];
  const raw = Array.from({ length: count }, (_, idx) => {
    const value = sizes[idx];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 100 / count;
  });
  const total = raw.reduce((acc, v) => acc + v, 0);
  if (total <= 0) {
    return Array.from({ length: count }, () => Math.round((100 / count) * 100) / 100);
  }
  const scaled = raw.map((v) => Math.max(10, (v / total) * 100));
  const scaledSum = scaled.reduce((acc, v) => acc + v, 0);
  const rounded = scaled.map((v) => Math.round((v / scaledSum) * 10000) / 100);
  const drift = Math.round((100 - rounded.reduce((acc, v) => acc + v, 0)) * 100) / 100;
  if (rounded.length > 0 && Math.abs(drift) > 0) {
    rounded[rounded.length - 1] =
      Math.round(((rounded[rounded.length - 1] ?? 0) + drift) * 100) / 100;
  }
  return rounded;
}

function collectReferencedPaths(node: EditorGroupNode, out = new Set<string>()): Set<string> {
  if (node.kind === 'leaf') {
    for (const p of node.tabs) out.add(p);
    return out;
  }
  for (const child of node.children) {
    collectReferencedPaths(child, out);
  }
  return out;
}

function pruneUnusedBuffers(
  root: EditorGroupNode,
  buffers: Readonly<Record<string, SharedFileBuffer>>,
): Readonly<Record<string, SharedFileBuffer>> {
  const referenced = collectReferencedPaths(root);
  let pruned = false;
  const next: Record<string, SharedFileBuffer> = {};
  for (const [key, buf] of Object.entries(buffers)) {
    if (referenced.has(key)) {
      next[key] = buf;
    } else {
      pruned = true;
    }
  }
  return pruned ? next : buffers;
}

function ensureBuffer(
  buffers: Readonly<Record<string, SharedFileBuffer>>,
  filePath: string,
): Readonly<Record<string, SharedFileBuffer>> {
  if (buffers[filePath]) return buffers;
  return { ...buffers, [filePath]: createEmptyBuffer(filePath) };
}

function mapLeaves(
  node: EditorGroupNode,
  fn: (leaf: EditorGroupLeaf) => EditorGroupLeaf,
): EditorGroupNode {
  if (node.kind === 'leaf') return fn(node);
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const updated = mapLeaves(child, fn);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...node, children: nextChildren } : node;
}

function updateLeafById(
  node: EditorGroupNode,
  groupId: string,
  fn: (leaf: EditorGroupLeaf) => EditorGroupLeaf,
): EditorGroupNode {
  return mapLeaves(node, (leaf) => (leaf.id === groupId ? fn(leaf) : leaf));
}

function removeLeafAndCollapse(
  node: EditorGroupNode,
  targetGroupId: string,
): EditorGroupNode | null {
  if (node.kind === 'leaf') {
    return node.id === targetGroupId ? null : node;
  }
  const keptChildren: EditorGroupNode[] = [];
  const keptSizes: number[] = [];
  let changed = false;
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (!child) continue;
    const updated = removeLeafAndCollapse(child, targetGroupId);
    if (updated !== child) changed = true;
    if (updated !== null) {
      keptChildren.push(updated);
      keptSizes.push(node.sizes[i] ?? 100 / node.children.length);
    }
  }
  if (!changed) return node;
  if (keptChildren.length === 0) return null;
  if (keptChildren.length === 1) return keptChildren[0] ?? null;
  return {
    ...node,
    children: keptChildren,
    sizes: normalizeSizes(keptSizes, keptChildren.length),
  };
}

function collapseEmptySplitLeaves(root: EditorGroupNode): EditorGroupNode {
  const leaves = listGroupLeaves(root);
  if (leaves.length <= 1) return root;
  let current = root;
  for (const leaf of leaves) {
    const remaining = listGroupLeaves(current);
    if (remaining.length <= 1) break;
    if (leaf.tabs.length === 0) {
      const next = removeLeafAndCollapse(current, leaf.id);
      if (next) current = next;
    }
  }
  return current;
}

function resolveValidActiveGroupId(
  root: EditorGroupNode,
  preferredGroupId: string,
  previousLeaves?: readonly EditorGroupLeaf[],
  removedGroupId?: string,
): string {
  if (findGroupLeaf(root, preferredGroupId)) return preferredGroupId;
  const remaining = listGroupLeaves(root);
  if (previousLeaves && removedGroupId) {
    const oldIdx = previousLeaves.findIndex((l) => l.id === removedGroupId);
    if (oldIdx >= 0) {
      const candidate =
        remaining[Math.min(oldIdx, remaining.length - 1)] ?? remaining[remaining.length - 1];
      if (candidate) return candidate.id;
    }
  }
  return remaining[0]?.id ?? DEFAULT_GROUP_ID;
}

function appendRecentlyClosed(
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

function removePathFromRecentlyClosed(
  existing: readonly RecentlyClosedTabEntry[] | undefined,
  filePath: string,
): readonly RecentlyClosedTabEntry[] | undefined {
  if (!existing || existing.length === 0) return existing;
  if (!existing.some((item) => item.path === filePath)) return existing;
  const filtered = existing.filter((item) => item.path !== filePath);
  return filtered.length > 0 ? filtered : undefined;
}

function buildRevealTarget(
  filePath: string,
  revealLine?: number,
  revealColumn?: number,
  range?: EditorTabRevealRange,
): EditorTabRevealTarget | undefined {
  const normalizedLine =
    typeof revealLine === 'number' && Number.isFinite(revealLine) && revealLine > 0
      ? Math.trunc(revealLine)
      : undefined;
  if (!normalizedLine) return undefined;
  const normalizedCol =
    typeof revealColumn === 'number' && Number.isFinite(revealColumn) && revealColumn > 0
      ? Math.trunc(revealColumn)
      : 1;
  const normalizedEndLine =
    typeof range?.endLine === 'number' && Number.isFinite(range.endLine) && range.endLine > 0
      ? Math.max(normalizedLine, Math.trunc(range.endLine))
      : undefined;
  const normalizedEndCol =
    typeof range?.endColumn === 'number' && Number.isFinite(range.endColumn) && range.endColumn > 0
      ? Math.trunc(range.endColumn)
      : undefined;
  return {
    path: filePath,
    line: normalizedLine,
    column: normalizedCol,
    ...(normalizedEndLine !== undefined ? { endLine: normalizedEndLine } : {}),
    ...(normalizedEndCol !== undefined ? { endColumn: normalizedEndCol } : {}),
    requestId: nextGroupRevealRequestId(),
  };
}

export function focusGroup(state: EditorGroupsState, groupId: string): EditorGroupsState {
  if (state.activeGroupId === groupId) return state;
  if (!findGroupLeaf(state.root, groupId)) return state;
  return { ...state, activeGroupId: groupId };
}

export function focusAdjacentGroup(
  state: EditorGroupsState,
  direction: 'next' | 'prev',
): EditorGroupsState {
  const leaves = listGroupLeaves(state.root);
  if (leaves.length <= 1) return state;
  const currentIdx = leaves.findIndex((l) => l.id === state.activeGroupId);
  const nextIdx =
    currentIdx < 0
      ? 0
      : (currentIdx + (direction === 'next' ? 1 : -1) + leaves.length) % leaves.length;
  const target = leaves[nextIdx];
  return target ? focusGroup(state, target.id) : state;
}

export function openFileInGroup(
  state: EditorGroupsState,
  filePath: string,
  options?: {
    readonly groupId?: string;
    readonly revealLine?: number;
    readonly revealColumn?: number;
    readonly range?: EditorTabRevealRange;
  },
): EditorGroupsState {
  if (!filePath) return state;
  const targetGroupId = options?.groupId ?? state.activeGroupId;
  const targetLeaf = findGroupLeaf(state.root, targetGroupId) ?? getActiveGroup(state);
  const revealTarget = buildRevealTarget(
    filePath,
    options?.revealLine,
    options?.revealColumn,
    options?.range,
  );
  const nextRecentlyClosed = removePathFromRecentlyClosed(state.recentlyClosed, filePath);
  const nextBuffers = ensureBuffer(state.buffers, filePath);

  const nextRoot = updateLeafById(state.root, targetLeaf.id, (leaf) => {
    const exists = leaf.tabs.includes(filePath);
    let nextTabs = leaf.tabs.slice();
    if (!exists) {
      if (nextTabs.length >= MAX_OPEN_EDITOR_TABS) {
        const evictIdx = nextTabs.findIndex(
          (p) => p !== leaf.activePath && !nextBuffers[p]?.isDirty,
        );
        if (evictIdx >= 0) nextTabs.splice(evictIdx, 1);
      }
      nextTabs = [...nextTabs, filePath];
    }
    const nextRevealByPath = revealTarget
      ? { ...(leaf.revealByPath ?? {}), [filePath]: revealTarget }
      : leaf.revealByPath;
    if (
      exists &&
      leaf.activePath === filePath &&
      !revealTarget &&
      leaf.revealByPath === nextRevealByPath
    ) {
      return leaf;
    }
    return {
      ...leaf,
      tabs: nextTabs,
      activePath: filePath,
      ...(nextRevealByPath ? { revealByPath: nextRevealByPath } : {}),
    };
  });

  const prunedBuffers = pruneUnusedBuffers(nextRoot, nextBuffers);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: targetLeaf.id,
    buffers: prunedBuffers,
    ...(nextRecentlyClosed
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
  };
}

function insertSplitLeaf(
  node: EditorGroupNode,
  sourceGroupId: string,
  orientation: SplitOrientation,
  newLeaf: EditorGroupLeaf,
  newBranchId: string,
): { readonly node: EditorGroupNode; readonly usedNewBranch: boolean; readonly inserted: boolean } {
  if (node.kind === 'leaf') {
    if (node.id !== sourceGroupId) {
      return { node, usedNewBranch: false, inserted: false };
    }
    return {
      node: {
        kind: 'branch',
        id: newBranchId,
        orientation,
        sizes: [50, 50],
        children: [node, newLeaf],
      },
      usedNewBranch: true,
      inserted: true,
    };
  }

  // If a direct child is the target leaf and this branch already has the same orientation,
  // insert right next to it and split that child's weight 50/50.
  const directIdx = node.children.findIndex(
    (child) => child.kind === 'leaf' && child.id === sourceGroupId,
  );
  if (directIdx >= 0 && node.orientation === orientation) {
    const nextChildren = node.children.slice();
    nextChildren.splice(directIdx + 1, 0, newLeaf);
    const nextSizes = node.sizes.slice();
    const sourceSize = nextSizes[directIdx] ?? 100 / node.children.length;
    const half = Math.round((sourceSize / 2) * 100) / 100;
    nextSizes.splice(directIdx, 1, half, Math.round((sourceSize - half) * 100) / 100);
    return {
      node: {
        ...node,
        children: nextChildren,
        sizes: normalizeSizes(nextSizes, nextChildren.length),
      },
      usedNewBranch: false,
      inserted: true,
    };
  }

  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (!child) continue;
    const res = insertSplitLeaf(child, sourceGroupId, orientation, newLeaf, newBranchId);
    if (res.inserted) {
      const nextChildren = node.children.slice();
      nextChildren[i] = res.node;
      return {
        node: { ...node, children: nextChildren },
        usedNewBranch: res.usedNewBranch,
        inserted: true,
      };
    }
  }
  return { node, usedNewBranch: false, inserted: false };
}

export function splitGroup(
  state: EditorGroupsState,
  sourceGroupId: string,
  orientation: SplitOrientation,
  filePath?: string,
): EditorGroupsState {
  const leaves = listGroupLeaves(state.root);
  if (leaves.length >= MAX_EDITOR_GROUPS) return state;
  const sourceLeaf = findGroupLeaf(state.root, sourceGroupId);
  if (!sourceLeaf) return state;
  const targetPath = filePath ?? sourceLeaf.activePath;
  if (!targetPath) return state;

  const newGroupId = `group-${state.nextGroupSeq}`;
  const newBranchId = `branch-${state.nextBranchSeq}`;
  const newLeaf: EditorGroupLeaf = {
    kind: 'leaf',
    id: newGroupId,
    tabs: [targetPath],
    activePath: targetPath,
  };

  const result = insertSplitLeaf(state.root, sourceGroupId, orientation, newLeaf, newBranchId);
  if (!result.inserted) return state;

  const nextBuffers = ensureBuffer(state.buffers, targetPath);
  const nextRecentlyClosed = removePathFromRecentlyClosed(state.recentlyClosed, targetPath);
  return {
    ...state,
    root: result.node,
    activeGroupId: newGroupId,
    buffers: nextBuffers,
    ...(nextRecentlyClosed
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
    nextGroupSeq: state.nextGroupSeq + 1,
    nextBranchSeq: result.usedNewBranch ? state.nextBranchSeq + 1 : state.nextBranchSeq,
  };
}

export function closeGroup(state: EditorGroupsState, groupId: string): EditorGroupsState {
  const prevLeaves = listGroupLeaves(state.root);
  if (prevLeaves.length <= 1) return state;
  const nextRoot = removeLeafAndCollapse(state.root, groupId);
  if (!nextRoot) return state;
  const nextActiveGroupId = resolveValidActiveGroupId(
    nextRoot,
    state.activeGroupId,
    prevLeaves,
    groupId,
  );
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
  };
}

export function closeTabInGroup(
  state: EditorGroupsState,
  groupId: string,
  filePath: string,
  cursor?: { readonly line: number; readonly column: number },
): EditorGroupsState {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const idx = leaf.tabs.indexOf(filePath);
  if (idx < 0) return state;

  const prevLeaves = listGroupLeaves(state.root);
  const nextTabs = leaf.tabs.filter((p) => p !== filePath);
  let nextActivePath = leaf.activePath;
  if (leaf.activePath === filePath) {
    nextActivePath = nextTabs[idx] ?? nextTabs[idx - 1] ?? null;
  }

  let nextRoot = updateLeafById(state.root, groupId, (current) => {
    let nextReveal = current.revealByPath;
    if (nextReveal && filePath in nextReveal) {
      const copy = { ...nextReveal };
      delete copy[filePath];
      nextReveal = Object.keys(copy).length > 0 ? copy : undefined;
    }
    return {
      ...current,
      tabs: nextTabs,
      activePath: nextActivePath,
      ...(nextReveal ? { revealByPath: nextReveal } : { revealByPath: undefined }),
    };
  });

  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(
    nextRoot,
    state.activeGroupId,
    prevLeaves,
    groupId,
  );

  const buf = state.buffers[filePath];
  const closedEntry: RecentlyClosedTabEntry | null =
    !isTransientExternalTabPath(filePath) && buf?.externalChange !== 'deleted'
      ? {
          path: filePath,
          ...(cursor && cursor.line > 0 ? { line: Math.trunc(cursor.line) } : {}),
          ...(cursor && cursor.line > 0 && cursor.column > 0
            ? { column: Math.trunc(cursor.column) }
            : {}),
        }
      : null;

  const nextRecentlyClosed = closedEntry
    ? appendRecentlyClosed(state.recentlyClosed, [closedEntry])
    : state.recentlyClosed;

  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...(nextRecentlyClosed
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
  };
}

export function closeOtherTabsInGroup(
  state: EditorGroupsState,
  groupId: string,
  keepPath: string,
): EditorGroupsState {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const closed: RecentlyClosedTabEntry[] = [];
  const nextTabs = leaf.tabs.filter((p) => {
    if (p === keepPath || state.buffers[p]?.isDirty) return true;
    if (!isTransientExternalTabPath(p)) closed.push({ path: p });
    return false;
  });
  if (nextTabs.length === leaf.tabs.length) return state;
  const nextActivePath = nextTabs.includes(keepPath)
    ? keepPath
    : (nextTabs[nextTabs.length - 1] ?? null);
  const nextRoot = updateLeafById(state.root, groupId, (current) => ({
    ...current,
    tabs: nextTabs,
    activePath: nextActivePath,
  }));
  const nextRecentlyClosed = appendRecentlyClosed(state.recentlyClosed, closed);
  return {
    ...state,
    root: nextRoot,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...(nextRecentlyClosed
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
  };
}

export function closeTabsToRightInGroup(
  state: EditorGroupsState,
  groupId: string,
  anchorPath: string,
): EditorGroupsState {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const anchorIdx = leaf.tabs.indexOf(anchorPath);
  if (anchorIdx < 0 || anchorIdx >= leaf.tabs.length - 1) return state;
  const closed: RecentlyClosedTabEntry[] = [];
  const nextTabs = leaf.tabs.filter((p, idx) => {
    if (idx <= anchorIdx || state.buffers[p]?.isDirty) return true;
    if (!isTransientExternalTabPath(p)) closed.push({ path: p });
    return false;
  });
  if (nextTabs.length === leaf.tabs.length) return state;
  const nextActivePath =
    leaf.activePath && nextTabs.includes(leaf.activePath) ? leaf.activePath : anchorPath;
  const nextRoot = updateLeafById(state.root, groupId, (current) => ({
    ...current,
    tabs: nextTabs,
    activePath: nextActivePath,
  }));
  const nextRecentlyClosed = appendRecentlyClosed(state.recentlyClosed, closed);
  return {
    ...state,
    root: nextRoot,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...(nextRecentlyClosed
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
  };
}

export function closeCleanTabsInGroup(
  state: EditorGroupsState,
  groupId: string,
): EditorGroupsState {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const prevLeaves = listGroupLeaves(state.root);
  const closed: RecentlyClosedTabEntry[] = [];
  const nextTabs = leaf.tabs.filter((p) => {
    if (state.buffers[p]?.isDirty) return true;
    if (!isTransientExternalTabPath(p)) closed.push({ path: p });
    return false;
  });
  if (nextTabs.length === leaf.tabs.length) return state;
  const nextActivePath =
    leaf.activePath && nextTabs.includes(leaf.activePath)
      ? leaf.activePath
      : (nextTabs[nextTabs.length - 1] ?? null);
  let nextRoot = updateLeafById(state.root, groupId, (current) => ({
    ...current,
    tabs: nextTabs,
    activePath: nextActivePath,
  }));
  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(
    nextRoot,
    state.activeGroupId,
    prevLeaves,
    groupId,
  );
  const nextRecentlyClosed = appendRecentlyClosed(state.recentlyClosed, closed);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...(nextRecentlyClosed
      ? { recentlyClosed: nextRecentlyClosed }
      : { recentlyClosed: undefined }),
  };
}

export function moveTabBetweenGroups(
  state: EditorGroupsState,
  fromGroupId: string,
  toGroupId: string,
  filePath: string,
  targetIndex?: number,
): EditorGroupsState {
  const fromLeaf = findGroupLeaf(state.root, fromGroupId);
  const toLeaf = findGroupLeaf(state.root, toGroupId);
  if (!fromLeaf || !toLeaf || !fromLeaf.tabs.includes(filePath)) return state;

  if (fromGroupId === toGroupId) {
    const currentIdx = fromLeaf.tabs.indexOf(filePath);
    const without = fromLeaf.tabs.filter((p) => p !== filePath);
    const adjustedIndex =
      targetIndex === undefined
        ? without.length
        : currentIdx >= 0 && currentIdx < targetIndex
          ? targetIndex - 1
          : targetIndex;
    const boundedIdx = Math.max(0, Math.min(without.length, adjustedIndex));
    if (boundedIdx === currentIdx) return state;
    without.splice(boundedIdx, 0, filePath);
    const nextRoot = updateLeafById(state.root, fromGroupId, (leaf) => ({
      ...leaf,
      tabs: without,
      activePath: filePath,
    }));
    return { ...state, root: nextRoot, activeGroupId: fromGroupId };
  }

  const prevLeaves = listGroupLeaves(state.root);
  const fromIdx = fromLeaf.tabs.indexOf(filePath);
  const nextFromTabs = fromLeaf.tabs.filter((p) => p !== filePath);
  const nextFromActive =
    fromLeaf.activePath === filePath
      ? (nextFromTabs[fromIdx] ?? nextFromTabs[fromIdx - 1] ?? null)
      : fromLeaf.activePath;

  const toWithout = toLeaf.tabs.filter((p) => p !== filePath);
  const boundedIdx =
    targetIndex === undefined
      ? toWithout.length
      : Math.max(0, Math.min(toWithout.length, targetIndex));
  toWithout.splice(boundedIdx, 0, filePath);

  let nextRoot = updateLeafById(state.root, fromGroupId, (leaf) => ({
    ...leaf,
    tabs: nextFromTabs,
    activePath: nextFromActive,
  }));
  nextRoot = updateLeafById(nextRoot, toGroupId, (leaf) => ({
    ...leaf,
    tabs: toWithout,
    activePath: filePath,
  }));
  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(nextRoot, toGroupId, prevLeaves, fromGroupId);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
  };
}

function updateBranchSizes(
  node: EditorGroupNode,
  branchId: string,
  sizes: readonly number[],
): EditorGroupNode {
  if (node.kind === 'leaf') return node;
  if (node.id === branchId) {
    return { ...node, sizes: normalizeSizes(sizes, node.children.length) };
  }
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const updated = updateBranchSizes(child, branchId, sizes);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...node, children: nextChildren } : node;
}

export function resizeBranch(
  state: EditorGroupsState,
  branchId: string,
  sizes: readonly number[],
): EditorGroupsState {
  const nextRoot = updateBranchSizes(state.root, branchId, sizes);
  return nextRoot === state.root ? state : { ...state, root: nextRoot };
}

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
  if (!existing) return state;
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
  if (!existing) return state;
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
  if (!existing || existing.draftContent === nextDraft) return state;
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
  if (!existing) return state;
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

function normalizePathSlashes(raw: string): string {
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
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

export function reopenLastClosedTabInActiveGroup(state: EditorGroupsState): {
  readonly state: EditorGroupsState;
  readonly reopenedPath: string | null;
} {
  const stack = state.recentlyClosed;
  if (!stack || stack.length === 0) {
    return { state, reopenedPath: null };
  }
  const activeGroup = getActiveGroup(state);
  const activeOpenSet = new Set(activeGroup.tabs);
  const remaining = stack.slice();
  while (remaining.length > 0) {
    const entry = remaining.pop();
    if (!entry || activeOpenSet.has(entry.path)) continue;
    const baseState: EditorGroupsState = {
      ...state,
      recentlyClosed: remaining.length > 0 ? remaining : undefined,
    };
    const nextState = openFileInGroup(baseState, entry.path, {
      groupId: activeGroup.id,
      revealLine: entry.line,
      revealColumn: entry.column,
    });
    return { state: nextState, reopenedPath: entry.path };
  }
  return { state: { ...state, recentlyClosed: undefined }, reopenedPath: null };
}

export function cycleTabInActiveGroup(
  state: EditorGroupsState,
  direction: 'next' | 'prev',
): EditorGroupsState {
  const activeGroup = getActiveGroup(state);
  if (activeGroup.tabs.length <= 1) return state;
  const activeIdx = activeGroup.activePath ? activeGroup.tabs.indexOf(activeGroup.activePath) : -1;
  const nextIdx =
    activeIdx < 0
      ? direction === 'next'
        ? 0
        : activeGroup.tabs.length - 1
      : (activeIdx + (direction === 'next' ? 1 : -1) + activeGroup.tabs.length) %
        activeGroup.tabs.length;
  const target = activeGroup.tabs[nextIdx];
  if (!target || target === activeGroup.activePath) return state;
  return openFileInGroup(state, target, { groupId: activeGroup.id });
}

export function activateTabByIndexInActiveGroup(
  state: EditorGroupsState,
  oneBasedIndex: number,
): EditorGroupsState {
  if (!Number.isInteger(oneBasedIndex) || oneBasedIndex < 1) return state;
  const activeGroup = getActiveGroup(state);
  const target = activeGroup.tabs[oneBasedIndex - 1];
  if (!target || target === activeGroup.activePath) return state;
  return openFileInGroup(state, target, { groupId: activeGroup.id });
}

// ---------------------------------------------------------------------------
// Persistence (v2 split tree + seamless v1 { paths, activePath } migration)
// ---------------------------------------------------------------------------

export interface PersistedGroupLeaf {
  readonly kind: 'leaf';
  readonly id: string;
  readonly tabs: readonly string[];
  readonly activePath: string | null;
}

export interface PersistedGroupBranch {
  readonly kind: 'branch';
  readonly id: string;
  readonly orientation: SplitOrientation;
  readonly sizes: readonly number[];
  readonly children: readonly PersistedGroupNode[];
}

export type PersistedGroupNode = PersistedGroupLeaf | PersistedGroupBranch;

export interface PersistedEditorGroupsV2 {
  readonly version: 2;
  readonly root: PersistedGroupNode;
  readonly activeGroupId: string;
}

function serializeNode(node: EditorGroupNode): PersistedGroupNode {
  if (node.kind === 'leaf') {
    const tabs = node.tabs
      .filter((p) => !isTransientExternalTabPath(p))
      .slice(0, MAX_OPEN_EDITOR_TABS);
    const activePath =
      node.activePath && tabs.includes(node.activePath)
        ? node.activePath
        : (tabs[tabs.length - 1] ?? null);
    return { kind: 'leaf', id: node.id, tabs, activePath };
  }
  return {
    kind: 'branch',
    id: node.id,
    orientation: node.orientation,
    sizes: normalizeSizes(node.sizes, node.children.length),
    children: node.children.map(serializeNode),
  };
}

export function serializeEditorGroups(state: EditorGroupsState): PersistedEditorGroupsV2 {
  return {
    version: 2,
    root: serializeNode(state.root),
    activeGroupId: state.activeGroupId,
  };
}

export function editorGroupsPersistenceKey(state: EditorGroupsState): string {
  return JSON.stringify(serializeEditorGroups(state));
}

function parsePersistedNode(raw: unknown): PersistedGroupNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.kind === 'leaf') {
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : DEFAULT_GROUP_ID;
    const rawTabs = Array.isArray(obj.tabs) ? obj.tabs : [];
    const tabs: string[] = [];
    const seen = new Set<string>();
    for (const item of rawTabs) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || isTransientExternalTabPath(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      tabs.push(trimmed);
      if (tabs.length >= MAX_OPEN_EDITOR_TABS) break;
    }
    const rawActive = typeof obj.activePath === 'string' ? obj.activePath.trim() : '';
    const activePath =
      rawActive && tabs.includes(rawActive) ? rawActive : (tabs[tabs.length - 1] ?? null);
    return { kind: 'leaf', id, tabs, activePath };
  }
  if (obj.kind === 'branch') {
    const orientation: SplitOrientation =
      obj.orientation === 'vertical' ? 'vertical' : 'horizontal';
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : 'branch-1';
    const rawChildren = Array.isArray(obj.children) ? obj.children : [];
    const children: PersistedGroupNode[] = [];
    for (const child of rawChildren) {
      const parsed = parsePersistedNode(child);
      if (parsed) children.push(parsed);
    }
    if (children.length === 0) return null;
    if (children.length === 1) return children[0] ?? null;
    const rawSizes = Array.isArray(obj.sizes)
      ? obj.sizes.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
      : [];
    return {
      kind: 'branch',
      id,
      orientation,
      sizes: normalizeSizes(rawSizes, children.length),
      children,
    };
  }
  return null;
}

export function parsePersistedEditorGroups(raw: unknown): PersistedEditorGroupsV2 | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version === 2) {
    const parsedRoot = parsePersistedNode(obj.root);
    if (!parsedRoot) return null;
    const leaves = listGroupLeaves(parsedRoot);
    const rawActiveGroupId = typeof obj.activeGroupId === 'string' ? obj.activeGroupId.trim() : '';
    const activeGroupId =
      rawActiveGroupId && leaves.some((l) => l.id === rawActiveGroupId)
        ? rawActiveGroupId
        : (leaves[0]?.id ?? DEFAULT_GROUP_ID);
    return { version: 2, root: parsedRoot, activeGroupId };
  }

  // Backward-compatible migration from legacy v1 { paths, activePath }
  const legacy = parsePersistedEditorTabs(raw);
  if (!legacy) return null;
  return {
    version: 2,
    root: {
      kind: 'leaf',
      id: DEFAULT_GROUP_ID,
      tabs: legacy.paths,
      activePath: legacy.activePath,
    },
    activeGroupId: DEFAULT_GROUP_ID,
  };
}

function maxNumericSuffix(ids: readonly string[], prefix: string): number {
  let max = 0;
  for (const id of ids) {
    if (id.startsWith(prefix)) {
      const n = Number.parseInt(id.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max;
}

function collectBranchIds(node: EditorGroupNode, out: string[] = []): string[] {
  if (node.kind === 'branch') {
    out.push(node.id);
    for (const child of node.children) collectBranchIds(child, out);
  }
  return out;
}

export function hydrateEditorGroups(
  current: EditorGroupsState,
  persisted: PersistedEditorGroupsV2,
): EditorGroupsState {
  const currentOpenPaths = getAllOpenPaths(current);
  // If user already opened files before async hydration resolved, preserve user's active session.
  if (currentOpenPaths.length > 0) {
    return current;
  }
  const leaves = listGroupLeaves(persisted.root);
  const buffers: Record<string, SharedFileBuffer> = {};
  for (const leaf of leaves) {
    for (const p of leaf.tabs) {
      if (!buffers[p]) buffers[p] = createEmptyBuffer(p);
    }
  }
  const maxGroup = maxNumericSuffix(
    leaves.map((l) => l.id),
    'group-',
  );
  const maxBranch = maxNumericSuffix(collectBranchIds(persisted.root), 'branch-');
  return {
    root: persisted.root,
    activeGroupId: resolveValidActiveGroupId(persisted.root, persisted.activeGroupId),
    buffers,
    nextGroupSeq: Math.max(2, maxGroup + 1),
    nextBranchSeq: Math.max(1, maxBranch + 1),
  };
}
