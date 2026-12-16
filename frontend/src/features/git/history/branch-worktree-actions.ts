/**
 * @file 组装本地分支右键菜单中的「工作树 ▸」二级子菜单项。
 * @implementation 根据工作树 scope、state 与桌面端可用性生成切换、打开目录和删除菜单项，保持 branch-sidebar 轻量化。
 * @updated 2026-12-16T07:07:00-08:00
 */
import { ArrowRightLeft, FolderGit2, FolderOpen, Trash2 } from 'lucide-react';
import type { GitBranch, GitWorktree } from '@shared/git/git-workbench';
import type { GitContextMenuItem } from '../context-menu';

export type WorktreeJumpTab = 'files' | 'worktrees';

export function resolveBranchWorktreeTab(worktree: GitWorktree): WorktreeJumpTab {
  return worktree.scope !== 'external' && worktree.state === 'ready' ? 'files' : 'worktrees';
}

export function findOccupiedWorktree(
  branch: GitBranch,
  currentTreeId: string,
  worktrees: readonly GitWorktree[],
): GitWorktree | undefined {
  if (branch.kind === 'local') {
    if (!branch.worktreeId || branch.worktreeId === currentTreeId) return undefined;
    return worktrees.find((wt) => wt.id === branch.worktreeId);
  }
  const slashIdx = branch.name.indexOf('/');
  const localName = slashIdx > 0 ? branch.name.slice(slashIdx + 1) : branch.name;
  return worktrees.find((wt) => wt.id !== currentTreeId && wt.branch === localName);
}

export interface BuildBranchWorktreeMenuOptions {
  branch: GitBranch;
  worktree: GitWorktree | undefined;
  canOpenDirectory: boolean;
  t: (key: string) => string;
  onJumpToWorktree: (worktreeId: string, preferredTab: WorktreeJumpTab) => void;
  onOpenDirectory: (worktree: GitWorktree) => void;
  onRequestRemove: (worktree: GitWorktree, branch: GitBranch) => void;
}

export function buildBranchWorktreeMenuItem({
  branch,
  worktree,
  canOpenDirectory,
  t,
  onJumpToWorktree,
  onOpenDirectory,
  onRequestRemove,
}: BuildBranchWorktreeMenuOptions): GitContextMenuItem | null {
  if (branch.kind !== 'local' || !worktree) return null;

  const preferredTab = resolveBranchWorktreeTab(worktree);
  const dirUnavailable = worktree.state === 'missing' || worktree.state === 'snapshotted';

  const children: GitContextMenuItem[] = [
    {
      label: t('branch.contextWorktreeSwitch'),
      icon: ArrowRightLeft,
      onClick: () => onJumpToWorktree(worktree.id, preferredTab),
    },
  ];

  if (canOpenDirectory) {
    children.push({
      label: t('branch.contextWorktreeOpenDir'),
      icon: FolderOpen,
      disabled: dirUnavailable,
      onClick: () => onOpenDirectory(worktree),
    });
  }

  if (worktree.scope !== 'project') {
    children.push({ divider: true, label: '' });
    children.push({
      label: t('branch.contextWorktreeRemove'),
      icon: Trash2,
      danger: true,
      onClick: () => onRequestRemove(worktree, branch),
    });
  }

  return {
    label: t('branch.contextWorktree'),
    icon: FolderGit2,
    children,
  };
}
