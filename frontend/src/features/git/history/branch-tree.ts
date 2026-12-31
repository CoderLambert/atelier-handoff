/**
 * @file 按 `/` 分隔符将 Git 分支列表构建为可折叠的目录树结构。
 * @implementation 复用列表排序，树形按路径分段并聚合分支名称，支持跨分隔符搜索高亮。
 * @updated 2027-01-01T00:52:00+08:00
 */
import type { GitBranch } from '@shared/git/git-workbench';
import type { BranchSortMode } from './branch-sort';

export interface BranchTreeFolderNode {
  kind: 'folder';
  key: string;
  name: string;
  /** 目录内全部完整分支名及当前分段字符区间，用于跨 `/` 搜索高亮并集投影 */
  branchNames: string[];
  segStart: number;
  segEnd: number;
  branchCount: number;
  latestTimestamp: number;
  children: BranchTreeNode[];
}

export interface BranchTreeLeafNode {
  kind: 'branch';
  key: string;
  label: string;
  segStart: number;
  segEnd: number;
  branch: GitBranch;
  latestTimestamp: number;
}

export type BranchTreeNode = BranchTreeFolderNode | BranchTreeLeafNode;

interface FolderBuilder {
  key: string;
  name: string;
  branchNames: string[];
  segStart: number;
  segEnd: number;
  folders: Map<string, FolderBuilder>;
  leaves: BranchTreeLeafNode[];
}

interface PathSegment {
  text: string;
  start: number;
  end: number;
}

function splitPathSegments(name: string): PathSegment[] {
  const result: PathSegment[] = [];
  let start = 0;
  for (let i = 0; i <= name.length; i++) {
    if (i === name.length || name[i] === '/') {
      if (i > start) {
        result.push({ text: name.slice(start, i), start, end: i });
      }
      start = i + 1;
    }
  }
  return result;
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
  if (sortMode === 'time' && a.latestTimestamp !== b.latestTimestamp) {
    return b.latestTimestamp > a.latestTimestamp ? 1 : -1;
  }
  // 同时间（含均缺省时间）或按名称排序时，优先展示无子目录的直接分支（如 main），再展示目录。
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
    branchNames: builder.branchNames,
    segStart: builder.segStart,
    segEnd: builder.segEnd,
    branchCount,
    latestTimestamp,
    children,
  };
}

export function buildBranchTree(
  branches: readonly GitBranch[],
  sortMode: BranchSortMode,
  scope: 'local' | 'remote',
  view: 'list' | 'tree' = 'tree',
): BranchTreeNode[] {
  if (view === 'list')
    return branches.map((branch) => ({
      kind: 'branch',
      key: scope + ':branch:' + branch.name,
      label: branch.name,
      segStart: 0,
      segEnd: branch.name.length,
      branch,
      latestTimestamp: parseTimestamp(branch.committedAt),
    }));
  const root: FolderBuilder = {
    key: scope,
    name: '',
    branchNames: [],
    segStart: 0,
    segEnd: 0,
    folders: new Map(),
    leaves: [],
  };

  for (const branch of branches) {
    const segments = splitPathSegments(branch.name);
    const ts = parseTimestamp(branch.committedAt);
    if (segments.length <= 1) {
      const only = segments[0];
      root.leaves.push({
        kind: 'branch',
        key: `${scope}:branch:${branch.name}`,
        label: only ? only.text : branch.name,
        segStart: only ? only.start : 0,
        segEnd: only ? only.end : branch.name.length,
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
      prefix = prefix ? `${prefix}/${seg.text}` : seg.text;
      let folder = current.folders.get(seg.text);
      if (!folder) {
        folder = {
          key: `${scope}:folder:${prefix}`,
          name: seg.text,
          branchNames: [branch.name],
          segStart: seg.start,
          segEnd: seg.end,
          folders: new Map(),
          leaves: [],
        };
        current.folders.set(seg.text, folder);
      } else {
        folder.branchNames.push(branch.name);
      }
      current = folder;
    }

    const leaf = segments[segments.length - 1];
    current.leaves.push({
      kind: 'branch',
      key: `${scope}:branch:${branch.name}`,
      label: leaf ? leaf.text : branch.name,
      segStart: leaf ? leaf.start : 0,
      segEnd: leaf ? leaf.end : branch.name.length,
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
