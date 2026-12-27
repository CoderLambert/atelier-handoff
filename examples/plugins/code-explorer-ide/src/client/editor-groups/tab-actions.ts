/**
 * @file 实现编辑器组与标签页的打开、分屏、关闭、移动、缩放与切换纯状态操作。
 * @implementation 覆盖 focusGroup/openFileInGroup/splitGroup/closeGroup/closeTabInGroup/moveTabBetweenGroups/resizeBranch 及快捷键切换。
 * @updated 2026-12-26T19:10:00-08:00
 */
import {
  isTransientExternalTabPath,
  MAX_OPEN_EDITOR_TABS,
  type EditorTabRevealRange,
  type RecentlyClosedTabEntry,
} from '../editor-tabs-store';
import {
  MAX_EDITOR_GROUPS,
  type EditorGroupBranch,
  type EditorGroupLeaf,
  type EditorGroupNode,
  type EditorGroupsState,
  type SplitOrientation,
} from './types';
import {
  appendRecentlyClosed,
  buildRevealTarget,
  collapseEmptySplitLeaves,
  ensureBuffer,
  findGroupLeaf,
  getActiveGroup,
  listGroupLeaves,
  mapLeaves,
  normalizeSizes,
  pruneUnusedBuffers,
  removeLeafAndCollapse,
  removePathFromRecentlyClosed,
  resolveValidActiveGroupId,
  updateLeafById,
} from './tree';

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
