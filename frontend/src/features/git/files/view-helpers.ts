/**
 * @file 提供 Git 文件列表分层、状态徽标与丢弃目标计算的纯函数辅助模块。
 * @implementation 根据变动层与状态码推导文件版本、徽标和丢弃目标，图片与文本差异共用版本选择。
 * @updated 2026-12-31T22:35:00+08:00
 */
import type {
  GitDiffLayer,
  GitFile,
  GitFileDiscardRequest,
  GitWorkingFileSource,
} from '@shared/git/git-workbench';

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

export function resolveFilePair(
  layer: GitDiffLayer,
  activeFile?: GitFile,
): { original: GitWorkingFileSource | null; modified: GitWorkingFileSource | null } {
  if (layer === 'untracked') return { original: null, modified: 'worktree' };
  if (layer === 'conflict') return { original: 'head', modified: 'worktree' };
  if (layer === 'staged') {
    return {
      original: activeFile?.index === 'A' ? null : 'head',
      modified: activeFile?.index === 'D' ? null : 'index',
    };
  }
  return { original: 'index', modified: activeFile?.worktree === 'D' ? null : 'worktree' };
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
