/**
 * @file 提供编辑器组树的查询、叶节点映射、折叠与缓冲区裁剪等基础纯函数。
 * @implementation 维护叶/分支遍历、百分比权重归一化、焦点回退与最近关闭历史队列。
 * @updated 2026-12-26T19:10:00-08:00
 */
import {
  isTransientExternalTabPath,
  MAX_RECENTLY_CLOSED_TABS,
  type EditorTabEntry,
  type EditorTabRevealRange,
  type EditorTabRevealTarget,
  type RecentlyClosedTabEntry,
} from '../editor-tabs-store';
import {
  DEFAULT_GROUP_ID,
  type EditorGroupBranch,
  type EditorGroupLeaf,
  type EditorGroupNode,
  type EditorGroupsState,
  type SharedFileBuffer,
} from './types';

let groupRevealRequestSeq = 0;

export function nextGroupRevealRequestId(): number {
  groupRevealRequestSeq += 1;
  return groupRevealRequestSeq;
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

export function normalizeSizes(sizes: readonly number[], count: number): number[] {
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

export function collectReferencedPaths(
  node: EditorGroupNode,
  out = new Set<string>(),
): Set<string> {
  if (node.kind === 'leaf') {
    for (const p of node.tabs) out.add(p);
    return out;
  }
  for (const child of node.children) {
    collectReferencedPaths(child, out);
  }
  return out;
}

export function pruneUnusedBuffers(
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

export function ensureBuffer(
  buffers: Readonly<Record<string, SharedFileBuffer>>,
  filePath: string,
): Readonly<Record<string, SharedFileBuffer>> {
  if (buffers[filePath]) return buffers;
  return { ...buffers, [filePath]: createEmptyBuffer(filePath) };
}

export function mapLeaves(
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

export function updateLeafById(
  node: EditorGroupNode,
  groupId: string,
  fn: (leaf: EditorGroupLeaf) => EditorGroupLeaf,
): EditorGroupNode {
  return mapLeaves(node, (leaf) => (leaf.id === groupId ? fn(leaf) : leaf));
}

export function removeLeafAndCollapse(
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

export function collapseEmptySplitLeaves(root: EditorGroupNode): EditorGroupNode {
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

export function resolveValidActiveGroupId(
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

export function buildRevealTarget(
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

export function normalizePathSlashes(raw: string): string {
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}
