/**
 * @file 渲染 Git 分支侧栏的悬浮卡片、右键菜单与各类分支/工作树确认对话框。
 * @implementation 集中托管 BranchSidebar 的浮层与弹窗视图，与分支树主渲染解耦。
 * @updated 2026-12-29T02:55:00-08:00
 */
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import type { GitBranch, GitOverview, GitWorktree } from '@shared/git/git-workbench';
import type { GitMergeRequest } from '@shared/desktop/git';
import { resolveDesktopFilesBridge } from '@/desktop-rpc/files';
import { resolveDesktopGitBridge as getDesktopGitBridge } from '@/desktop-rpc/git';
import { buildBranchWorktreeMenuItem, type WorktreeJumpTab } from './branch-worktree-actions';
import { resolveRemoteCheckoutTarget } from './branch-sort';
import { GitContextMenu, type GitContextMenuItem } from '../context-menu';
import {
  GitCheckoutDirtyModal,
  GitDeleteBranchModal,
  GitRenameBranchModal,
} from '../branch-dialogs';
import { GitBranchHoverCard } from './branch-hover-card';
import { WorktreeRemoveDialog } from './worktree-remove-dialog';

export interface HoveredBranchData {
  branch: GitBranch;
  worktreePath?: string;
}

export interface BranchSidebarOverlaysProps {
  projectId: string;
  overview: GitOverview;
  tree: GitWorktree;
  activeItem: { item: HoveredBranchData; rect: DOMRect } | null;
  contextMenu: { x: number; y: number; items: GitContextMenuItem[] } | null;
  onCloseContextMenu: () => void;
  renameBranch: string | null;
  onCloseRenameBranch: () => void;
  removeWorktreeTarget: { worktree: GitWorktree; branchName: string } | null;
  onCloseRemoveWorktree: () => void;
  deleteBranch: GitBranch | null;
  onCloseDeleteBranch: () => void;
  dirtyCheckoutTarget: { name: string; startPoint?: string } | null;
  onCloseDirtyCheckout: () => void;
  mergeRequest: GitMergeRequest | null;
  mergeTargetName: string;
  merging: boolean;
  onCloseMergeRequest: () => void;
  onConfirmMerge: () => void;
  onBusy?: (busy: boolean) => void;
  onRefreshAll?: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
  onWorktreeRemoved?: (worktreeId: string) => void;
}

export function GitBranchSidebarOverlays({
  projectId,
  overview,
  tree,
  activeItem,
  contextMenu,
  onCloseContextMenu,
  renameBranch,
  onCloseRenameBranch,
  removeWorktreeTarget,
  onCloseRemoveWorktree,
  deleteBranch,
  onCloseDeleteBranch,
  dirtyCheckoutTarget,
  onCloseDirtyCheckout,
  mergeRequest,
  mergeTargetName,
  merging,
  onCloseMergeRequest,
  onConfirmMerge,
  onBusy,
  onRefreshAll,
  showToast,
  onWorktreeRemoved,
}: BranchSidebarOverlaysProps) {
  const { t } = useUiTranslation('git');

  return (
    <>
      {activeItem && (
        <GitBranchHoverCard
          branch={activeItem.item.branch}
          rect={activeItem.rect}
          worktreePath={activeItem.item.worktreePath}
          ahead={activeItem.item.branch.ahead}
          behind={activeItem.item.branch.behind}
        />
      )}

      {contextMenu && (
        <GitContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={onCloseContextMenu}
        />
      )}

      {renameBranch && (
        <GitRenameBranchModal
          open
          onOpenChange={(o) => !o && onCloseRenameBranch()}
          cwd={tree.path}
          oldName={renameBranch}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? (() => {})}
        />
      )}

      {removeWorktreeTarget && (
        <WorktreeRemoveDialog
          key={removeWorktreeTarget.worktree.id}
          open
          projectId={projectId}
          worktree={removeWorktreeTarget.worktree}
          branchName={removeWorktreeTarget.branchName}
          mainHeadBranch={overview.worktrees.find((wt) => wt.scope === 'project')?.branch ?? null}
          onOpenChange={(o) => !o && onCloseRemoveWorktree()}
          onRemoved={(worktreeId) => {
            onWorktreeRemoved?.(worktreeId);
            onRefreshAll?.();
          }}
          onBusy={onBusy}
          showToast={showToast}
        />
      )}

      {deleteBranch && (
        <GitDeleteBranchModal
          open
          onOpenChange={(o) => !o && onCloseDeleteBranch()}
          cwd={tree.path}
          branchName={deleteBranch.name}
          remoteOid={deleteBranch.kind === 'remote' ? deleteBranch.oid : undefined}
          onBusy={onBusy}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? (() => {})}
        />
      )}

      {dirtyCheckoutTarget && (
        <GitCheckoutDirtyModal
          open
          onOpenChange={(o) => !o && onCloseDirtyCheckout()}
          cwd={tree.path}
          targetBranch={dirtyCheckoutTarget.name}
          startPoint={dirtyCheckoutTarget.startPoint}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? (() => {})}
        />
      )}

      {mergeRequest && (
        <Dialog open onOpenChange={(o) => !merging && !o && onCloseMergeRequest()}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t('branch.mergeConfirmTitle')}</DialogTitle>
              <DialogDescription className="text-xs pt-2">
                {t(
                  mergeRequest.direction === 'currentIntoTarget'
                    ? 'branch.mergeCurrentIntoConfirmDesc'
                    : 'branch.mergeConfirmDesc',
                  {
                    name: mergeRequest.source.name,
                    target: mergeTargetName,
                  },
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={merging}
                onClick={onCloseMergeRequest}
              >
                {t('actions.cancel')}
              </Button>
              <Button type="button" size="sm" disabled={merging} onClick={onConfirmMerge}>
                {merging ? t('branch.merging') : t('branch.mergeSubmit')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function buildBranchContextMenuItems({
  branch,
  tree,
  projectId,
  worktreeMap,
  t,
  onCheckoutBranch,
  onRequestMerge,
  onRequestRename,
  onRequestDelete,
  onRequestRemoveWorktree,
  onJumpToWorktree,
  showToast,
}: {
  branch: GitBranch;
  tree: GitWorktree;
  projectId: string;
  worktreeMap: ReadonlyMap<string, GitWorktree>;
  t: (key: string) => string;
  onCheckoutBranch: (branch: GitBranch) => void;
  onRequestMerge: (req: GitMergeRequest) => void;
  onRequestRename: (branchName: string) => void;
  onRequestDelete: (branch: GitBranch) => void;
  onRequestRemoveWorktree: (target: { worktree: GitWorktree; branchName: string }) => void;
  onJumpToWorktree?: (worktreeId: string, preferredTab: WorktreeJumpTab) => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}): GitContextMenuItem[] | null {
  const isHead = branch.kind === 'local' && branch.name === tree.branch;
  const bridge = getDesktopGitBridge();
  const canUseDesktopGit = Boolean(bridge && tree.path);
  const mergeIntoWorktree = () =>
    onRequestMerge({
      cwd: tree.path,
      direction: 'intoCurrent',
      source: { kind: branch.kind, name: branch.name },
      targetBranch: tree.branch,
    });

  if (branch.kind === 'local') {
    const targetWorktree = branch.worktreeId ? worktreeMap.get(branch.worktreeId) : undefined;
    const targetWorktreeUnavailable = Boolean(targetWorktree && targetWorktree.state !== 'ready');
    const mergeCurrentIntoTarget = () => {
      if (!tree.branch) return;
      onRequestMerge({
        cwd: tree.path,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: tree.branch },
        targetBranch: branch.name,
      });
    };
    const filesBridge = resolveDesktopFilesBridge();
    const worktreeMenuItem = buildBranchWorktreeMenuItem({
      branch,
      worktree: targetWorktree,
      canOpenDirectory: Boolean(filesBridge),
      t,
      onJumpToWorktree: (worktreeId, preferredTab) => onJumpToWorktree?.(worktreeId, preferredTab),
      onOpenDirectory: (wt) => {
        if (!filesBridge) return;
        void filesBridge
          .openGitWorktree({ projectId, worktreeId: wt.id })
          .then((opened) => {
            if (!opened) showToast?.(t('branch.contextWorktreeOpenDirFailed'), 'error');
          })
          .catch(() => showToast?.(t('branch.contextWorktreeOpenDirFailed'), 'error'));
      },
      onRequestRemove: (wt, targetBranch) =>
        onRequestRemoveWorktree({ worktree: wt, branchName: targetBranch.name }),
    });
    if (!canUseDesktopGit) {
      return worktreeMenuItem ? [worktreeMenuItem] : null;
    }
    return [
      {
        label: t('branch.contextSwitch'),
        disabled: isHead,
        onClick: () => onCheckoutBranch(branch),
      },
      {
        label: t('branch.contextMerge'),
        disabled: isHead,
        onClick: mergeIntoWorktree,
      },
      {
        label: t('branch.contextMergeCurrentInto'),
        disabled: isHead || !tree.branch || targetWorktreeUnavailable,
        onClick: mergeCurrentIntoTarget,
      },
      {
        label: t('branch.contextRename'),
        onClick: () => onRequestRename(branch.name),
      },
      ...(worktreeMenuItem ? [{ divider: true, label: '' }, worktreeMenuItem] : []),
      { divider: true, label: '' },
      {
        label: t('branch.contextDelete'),
        disabled: isHead || Boolean(branch.worktreeId),
        hint: isHead
          ? t('branch.contextDeleteHeadHint')
          : branch.worktreeId
            ? t('branch.contextDeleteWorktreeHint')
            : undefined,
        danger: true,
        onClick: () => onRequestDelete(branch),
      },
    ];
  }

  if (!canUseDesktopGit) return null;
  const isSameAsHead = resolveRemoteCheckoutTarget(branch.name) === tree.branch;
  return [
    {
      label: t('branch.contextCheckoutRemote'),
      disabled: isSameAsHead,
      onClick: () => onCheckoutBranch(branch),
    },
    {
      label: t('branch.contextMerge'),
      onClick: mergeIntoWorktree,
    },
    { divider: true, label: '' },
    {
      label: t('branch.contextDeleteRemote'),
      danger: true,
      onClick: () => onRequestDelete(branch),
    },
  ];
}
