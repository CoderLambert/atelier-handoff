/**
 * @file 按 `/` 分隔符将 Git 分支列表构建为可折叠的目录树结构。
 * @implementation 复用排序模式（时间倒序按子树最新提交时间，名称排序将顶层分支置于目录之前），不改动原始分支名契约。
 * @updated 2026-12-16T17:55:00-08:00
 */
import type { GitBranch } from '@shared/git/git-workbench';
import type { BranchSortMode } from './branch-sort';

export interface BranchTreeFolderNode {
  kind: 'folder';
  key: string;
  name: string;
  branchCount: number;
  latestTimestamp: number;
  children: BranchTreeNode[];
}

export interface BranchTreeLeafNode {
  kind: 'branch';
  key: string;
  label: string;
  branch: GitBranch;
  latestTimestamp: number;
}

export type BranchTreeNode = BranchTreeFolderNode | BranchTreeLeafNode;

interface FolderBuilder {
  key: string;
  name: string;
  folders: Map<string, FolderBuilder>;
  leaves: BranchTreeLeafNode[];
}

function parseTimestamp(iso?: string): number {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? Number.NEGATIVE_INFINITY : ts;
}

function nodeSortLabel(node: BranchTreeNode): string {
  return node.kind === 'folder' ? node.name : node.label;
}

function compareTreeNodes(a: BranchTreeNode, b: BranchTreeNode, sortMode: BranchSortMode): number {
  if (sortMode === 'time') {
    const diff = b.latestTimestamp - a.latestTimestamp;
    if (diff !== 0) return diff;
  }
  // 同时间或按名称排序时，优先展示无子目录的直接分支（如 main），再展示目录。
  if (a.kind !== b.kind) {
    return a.kind === 'branch' ? -1 : 1;
  }
  return nodeSortLabel(a).localeCompare(nodeSortLabel(b), undefined, { sensitivity: 'base' });
}

function finalizeFolder(builder: FolderBuilder, sortMode: BranchSortMode): BranchTreeFolderNode {
  const children: BranchTreeNode[] = [...builder.leaves];
  for (const sub of builder.folders.values()) {
    children.push(finalizeFolder(sub, sortMode));
  }
  children.sort((a, b) => compareTreeNodes(a, b, sortMode));

  let branchCount = 0;
  let latestTimestamp = Number.NEGATIVE_INFINITY;
  for (const child of children) {
    branchCount += child.kind === 'folder' ? child.branchCount : 1;
    if (child.latestTimestamp > latestTimestamp) {
      latestTimestamp = child.latestTimestamp;
    }
  }

  return {
    kind: 'folder',
    key: builder.key,
    name: builder.name,
    branchCount,
    latestTimestamp,
    children,
  };
}

export function buildBranchTree(
  branches: readonly GitBranch[],
  sortMode: BranchSortMode,
  scope: 'local' | 'remote',
): BranchTreeNode[] {
  const root: FolderBuilder = {
    key: scope,
    name: '',
    folders: new Map(),
    leaves: [],
  };

  for (const branch of branches) {
    const segments = branch.name.split('/').filter(Boolean);
    const ts = parseTimestamp(branch.committedAt);
    if (segments.length <= 1) {
      root.leaves.push({
        kind: 'branch',
        key: `${scope}:branch:${branch.name}`,
        label: segments[0] ?? branch.name,
        branch,
        latestTimestamp: ts,
      });
      continue;
    }

    let current = root;
    let prefix = '';
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      if (!seg) continue;
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let folder = current.folders.get(seg);
      if (!folder) {
        folder = {
          key: `${scope}:folder:${prefix}`,
          name: seg,
          folders: new Map(),
          leaves: [],
        };
        current.folders.set(seg, folder);
      }
      current = folder;
    }

    const leafLabel = segments[segments.length - 1] ?? branch.name;
    current.leaves.push({
      kind: 'branch',
      key: `${scope}:branch:${branch.name}`,
      label: leafLabel,
      branch,
      latestTimestamp: ts,
    });
  }

  const nodes: BranchTreeNode[] = [...root.leaves];
  for (const sub of root.folders.values()) {
    nodes.push(finalizeFolder(sub, sortMode));
  }
  nodes.sort((a, b) => compareTreeNodes(a, b, sortMode));
  return nodes;
}
