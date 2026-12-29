/**
 * @file 构建提交详情的压缩文件树纯数据模型。
 * @implementation 按 path 与 previousPath 大小写无关筛选，执行 GitHub PR 风格单链目录压缩，目录优先按字母排序并同步输出供 J/K 导航使用的扁平文件序列。
 * @updated 2026-12-29T02:30:00-08:00
 */
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import { commitFileKey } from './commit-diff-collapse';

export interface CommitFileTreeEntry {
  readonly key: string;
  readonly file: GitCommitFileSummary;
  readonly originalIndex: number;
}

export interface CommitFileTreeFolderNode {
  readonly kind: 'folder';
  readonly path: string;
  readonly label: string;
  readonly children: readonly CommitFileTreeNode[];
  readonly fileCount: number;
}

export interface CommitFileTreeFileNode {
  readonly kind: 'file';
  readonly path: string;
  readonly label: string;
  readonly entry: CommitFileTreeEntry;
}

export type CommitFileTreeNode = CommitFileTreeFolderNode | CommitFileTreeFileNode;

export interface CompactedCommitFileTree {
  readonly roots: readonly CommitFileTreeNode[];
  readonly orderedFiles: readonly CommitFileTreeEntry[];
  readonly totalMatched: number;
}

interface MutableFolder {
  name: string;
  path: string;
  folders: Map<string, MutableFolder>;
  files: CommitFileTreeFileNode[];
}

function compareLabels(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

function getOrCreateFolder(parent: MutableFolder, segment: string): MutableFolder {
  const existing = parent.folders.get(segment);
  if (existing) return existing;
  const nextPath = parent.path ? `${parent.path}/${segment}` : segment;
  const created: MutableFolder = {
    name: segment,
    path: nextPath,
    folders: new Map(),
    files: [],
  };
  parent.folders.set(segment, created);
  return created;
}

function finalizeFolder(
  folder: MutableFolder,
  orderedFiles: CommitFileTreeEntry[],
): CommitFileTreeFolderNode {
  let current = folder;
  const labelParts = [current.name];

  while (current.folders.size === 1 && current.files.length === 0) {
    const onlyChild = current.folders.values().next().value;
    if (!onlyChild) break;
    current = onlyChild;
    labelParts.push(current.name);
  }

  const childFolders = Array.from(current.folders.values())
    .sort((a, b) => compareLabels(a.name, b.name))
    .map((child) => finalizeFolder(child, orderedFiles));

  const childFiles = [...current.files].sort((a, b) => compareLabels(a.label, b.label));
  for (const fileNode of childFiles) {
    orderedFiles.push(fileNode.entry);
  }

  const fileCount = childFolders.reduce((sum, node) => sum + node.fileCount, 0) + childFiles.length;

  return {
    kind: 'folder',
    path: current.path,
    label: labelParts.join('/'),
    children: [...childFolders, ...childFiles],
    fileCount,
  };
}

function matchesQuery(file: GitCommitFileSummary, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  if (file.path.toLowerCase().includes(normalizedQuery)) return true;
  return Boolean(file.previousPath?.toLowerCase().includes(normalizedQuery));
}

export function buildCompactedCommitFileTree(
  files: readonly GitCommitFileSummary[],
  filterQuery: string,
): CompactedCommitFileTree {
  const normalizedQuery = filterQuery.trim().toLowerCase();
  const root: MutableFolder = {
    name: '',
    path: '',
    folders: new Map(),
    files: [],
  };

  let totalMatched = 0;
  files.forEach((file, originalIndex) => {
    if (!matchesQuery(file, normalizedQuery)) return;
    totalMatched += 1;
    const segments = file.path.split('/').filter((segment) => segment.length > 0);
    const fileName = segments.pop() ?? file.path;
    let cursor = root;
    for (const segment of segments) {
      cursor = getOrCreateFolder(cursor, segment);
    }
    const entry: CommitFileTreeEntry = {
      key: commitFileKey(file, originalIndex),
      file,
      originalIndex,
    };
    cursor.files.push({
      kind: 'file',
      path: file.path,
      label: fileName,
      entry,
    });
  });

  if (totalMatched === 0) {
    return { roots: [], orderedFiles: [], totalMatched: 0 };
  }

  const orderedFiles: CommitFileTreeEntry[] = [];
  const rootFolders = Array.from(root.folders.values())
    .sort((a, b) => compareLabels(a.name, b.name))
    .map((folder) => finalizeFolder(folder, orderedFiles));

  const rootFiles = [...root.files].sort((a, b) => compareLabels(a.label, b.label));
  for (const fileNode of rootFiles) {
    orderedFiles.push(fileNode.entry);
  }

  return {
    roots: [...rootFolders, ...rootFiles],
    orderedFiles,
    totalMatched,
  };
}
