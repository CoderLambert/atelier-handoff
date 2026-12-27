/**
 * @file 实现编辑器组树 v2 持久化序列化、解析与从 v1 扁平标签的平滑迁移水合。
 * @implementation 过滤瞬态外部路径、校验树结构合法性并恢复最大组/分支自增序列。
 * @updated 2026-12-26T19:10:00-08:00
 */
import {
  isTransientExternalTabPath,
  MAX_OPEN_EDITOR_TABS,
  parsePersistedEditorTabs,
} from '../editor-tabs-store';
import {
  DEFAULT_GROUP_ID,
  MAX_EDITOR_GROUPS,
  type EditorGroupNode,
  type EditorGroupsState,
  type PersistedEditorGroupsV2,
  type PersistedGroupBranch,
  type PersistedGroupLeaf,
  type PersistedGroupNode,
  type SharedFileBuffer,
  type SplitOrientation,
} from './types';
import {
  createEmptyBuffer,
  createEmptyEditorGroupsState,
  getAllOpenPaths,
  listGroupLeaves,
  normalizeSizes,
  resolveValidActiveGroupId,
} from './tree';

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
