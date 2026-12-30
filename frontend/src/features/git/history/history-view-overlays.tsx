/**
 * @file 聚合 Git 历史视图的右键菜单与弹窗叠层（新建分支/标签、Reset/Revert/Cherry-pick、分支与标签对比）。
 * @implementation 承接 history-view 托管的弹窗状态并集中渲染，降低主视图文件体积与耦合度。
 * @updated 2026-12-29T20:54:00-08:00
 */
import { Copy, GitBranch as BranchIcon, RotateCcw, Tag } from 'lucide-react';
import type { GitBranch, GitCommit, GitTag, GitWorktree } from '@shared/git/git-workbench';
import { GitCreateBranchModal } from '../branch-dialogs';
import { GitCherryPickModal, GitResetModal, GitRevertModal } from '../commit-dialogs';
import { GitContextMenu, type GitContextMenuItem } from '../context-menu';
import type { GitCommitDetailCompareTarget } from './commit-detail-pane';
import { ComparePickerDialog } from './compare-picker-dialog';
import { CreateTagDialog } from './create-tag-dialog';

export interface CommitActionModalState {
  open: boolean;
  commitHash: string;
  commitSubject?: string;
}

export interface CommitContextMenuHandlers {
  onCreateBranch: (commit: GitCommit) => void;
  onCreateTag: (commit: GitCommit) => void;
  onReset: (commit: GitCommit) => void;
  onRevert: (commit: GitCommit) => void;
  onCherryPick: (commit: GitCommit) => void;
  onCopyHash: (commit: GitCommit) => void;
}

export function buildCommitContextMenuItems(
  commitItem: GitCommit,
  labels: {
    createBranch: string;
    createTag: string;
    reset: string;
    revert: string;
    cherryPick: string;
    copyHash: string;
  },
  handlers: CommitContextMenuHandlers,
): GitContextMenuItem[] {
  return [
    {
      label: labels.createBranch,
      icon: BranchIcon,
      onClick: () => handlers.onCreateBranch(commitItem),
    },
    {
      label: labels.createTag,
      icon: Tag,
      onClick: () => handlers.onCreateTag(commitItem),
    },
    {
      label: labels.reset,
      icon: RotateCcw,
      onClick: () => handlers.onReset(commitItem),
    },
    {
      label: labels.revert,
      icon: RotateCcw,
      onClick: () => handlers.onRevert(commitItem),
    },
    {
      label: labels.cherryPick,
      icon: Copy,
      onClick: () => handlers.onCherryPick(commitItem),
    },
    { divider: true, label: '' },
    {
      label: labels.copyHash,
      icon: Copy,
      onClick: () => handlers.onCopyHash(commitItem),
    },
  ];
}

export interface GitHistoryViewOverlaysProps {
  projectId: string;
  tree: GitWorktree;
  branches: readonly GitBranch[];
  tags: readonly GitTag[];
  contextMenu: { x: number; y: number; items: GitContextMenuItem[] } | null;
  onCloseContextMenu: () => void;
  createBranchState: { open: boolean; startPoint?: string };
  onCreateBranchOpenChange: (open: boolean) => void;
  resetState: CommitActionModalState | null;
  onCloseReset: () => void;
  revertState: CommitActionModalState | null;
  onCloseRevert: () => void;
  cherryPickState: CommitActionModalState | null;
  onCloseCherryPick: () => void;
  comparePickerOpen: boolean;
  onComparePickerOpenChange: (open: boolean) => void;
  compareTarget: GitCommitDetailCompareTarget | null;
  onConfirmCompare: (pair: GitCommitDetailCompareTarget) => void;
  createTagState: { open: boolean; targetRef?: string; targetSubject?: string };
  onCreateTagOpenChange: (open: boolean) => void;
  onRefreshAll?: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function GitHistoryViewOverlays({
  projectId,
  tree,
  branches,
  tags,
  contextMenu,
  onCloseContextMenu,
  createBranchState,
  onCreateBranchOpenChange,
  resetState,
  onCloseReset,
  revertState,
  onCloseRevert,
  cherryPickState,
  onCloseCherryPick,
  comparePickerOpen,
  onComparePickerOpenChange,
  compareTarget,
  onConfirmCompare,
  createTagState,
  onCreateTagOpenChange,
  onRefreshAll,
  showToast,
}: GitHistoryViewOverlaysProps) {
  const noopToast = () => {};

  return (
    <>
      {contextMenu && (
        <GitContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={onCloseContextMenu}
        />
      )}

      <GitCreateBranchModal
        open={createBranchState.open}
        onOpenChange={onCreateBranchOpenChange}
        cwd={tree.path}
        startPoint={createBranchState.startPoint}
        onSuccess={() => onRefreshAll?.()}
        showToast={showToast ?? noopToast}
      />

      {resetState && (
        <GitResetModal
          open={resetState.open}
          onOpenChange={(open) => !open && onCloseReset()}
          cwd={tree.path}
          commitHash={resetState.commitHash}
          commitSubject={resetState.commitSubject}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? noopToast}
        />
      )}

      {revertState && (
        <GitRevertModal
          open={revertState.open}
          onOpenChange={(open) => !open && onCloseRevert()}
          cwd={tree.path}
          commitHash={revertState.commitHash}
          commitSubject={revertState.commitSubject}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? noopToast}
        />
      )}

      {cherryPickState && (
        <GitCherryPickModal
          open={cherryPickState.open}
          onOpenChange={(open) => !open && onCloseCherryPick()}
          cwd={tree.path}
          commitHash={cherryPickState.commitHash}
          commitSubject={cherryPickState.commitSubject}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? noopToast}
        />
      )}

      <ComparePickerDialog
        open={comparePickerOpen}
        onOpenChange={onComparePickerOpenChange}
        branches={branches}
        tags={tags}
        currentBranch={tree.branch}
        initialBaseRef={compareTarget?.baseRef}
        initialHeadRef={compareTarget?.headRef}
        onConfirm={onConfirmCompare}
      />

      <CreateTagDialog
        open={createTagState.open}
        onOpenChange={onCreateTagOpenChange}
        projectId={projectId}
        worktreeId={tree.id}
        targetRef={createTagState.targetRef}
        targetSubject={createTagState.targetSubject}
        showToast={showToast}
      />
    </>
  );
}
