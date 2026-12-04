/**
 * @file 提供 Git 文件列表分层、状态徽标与丢弃目标计算的纯函数辅助模块。
 * @implementation 剥离文件分层过滤、状态码映射、全量丢弃目标组装与完整文件读取来源推导，保持视图组件聚焦交互编排。
 * @updated 2026-12-04T06:36:00Z
 */
import type { GitDiffLayer, GitFile, GitFileDiscardRequest } from '@shared/git/git-workbench';

export const GIT_DIFF_LAYERS = ['staged', 'unstaged', 'untracked', 'conflict'] as const;

export const FILE_BADGES = {
  M: { message: 'file.modified', variant: 'info' },
  A: { message: 'file.added', variant: 'success' },
  D: { message: 'file.deleted', variant: 'destructive' },
  R: { message: 'file.renamed', variant: 'info' },
  C: { message: 'file.copied', variant: 'info' },
  T: { message: 'file.typeChanged', variant: 'warning' },
  U: { message: 'file.conflict', variant: 'warning' },
  '?': { message: 'file.untracked', variant: 'outline' },
} as const;

export function knownStatus(code: string): code is keyof typeof FILE_BADGES {
  return Object.hasOwn(FILE_BADGES, code);
}

export function layerFiles(file: GitFile, layer: GitDiffLayer): boolean {
  if (file.kind !== 'tracked') return file.kind === layer;
  return layer === 'staged' ? file.index !== '.' : layer === 'unstaged' && file.worktree !== '.';
}

export function fileChangeCode(file: GitFile, layer: GitDiffLayer): string {
  return layer === 'conflict' ? 'U' : layer === 'staged' ? file.index : file.worktree;
}

export function collectAllDiscardTargets(
  files: readonly GitFile[],
): GitFileDiscardRequest['targets'] {
  return files.flatMap<GitFileDiscardRequest['targets'][number]>(({ path, kind, index }) =>
    kind === 'conflict' || path.endsWith('/')
      ? []
      : [
          {
            path,
            layer: kind === 'untracked' ? 'untracked' : index !== '.' ? 'staged' : 'unstaged',
          },
        ],
  );
}

export function resolveFullFileSource(
  layer: GitDiffLayer | undefined,
  activeFile: GitFile | undefined,
): 'head' | 'index' | 'worktree' {
  if (layer === 'staged') {
    return activeFile?.index === 'D' ? 'head' : 'index';
  }
  return activeFile?.worktree === 'D' ? 'index' : 'worktree';
}
