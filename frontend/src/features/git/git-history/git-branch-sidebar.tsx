/**
 * @file 展示 Git 工作树 HEAD 卡片与可筛选的分组分支侧栏。
 * @implementation 按本地和远端分组分支，支持双向分支合并确认与结果提示，保持当前工作树状态清晰。
 * @updated 2026-12-02T01:26:00+08:00
 */
import { useCallback, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import type { GitBranch, GitOverview, GitWorktree } from '@shared/git-workbench';
import type { GitMergeRequest, GitRepoStatus } from '@shared/desktop-git';
import { resolveDesktopGitBridge as getDesktopGitBridge } from '@/desktop-rpc/git';
import { GitContextMenu, type GitContextMenuItem } from '../git-context-menu';
import {
  GitCheckoutDirtyModal,
  GitDeleteBranchModal,
  GitRenameBranchModal,
} from '../git-branch-dialogs';
import { GitBranchGroup } from './git-branch-group';
import { GitBranchItem } from './git-branch-item';
import { GitHeadCard } from './git-head-card';
import { useHoverCard } from './use-hover-card';
import { GitBranchHoverCard } from './git-branch-hover-card';
import { GitCollapsibleSearch } from './git-collapsible-search';

interface HoveredBranchData {
  branch: GitBranch;
  worktreePath?: string;
}

export interface GitBranchSidebarProps {
  overview: GitOverview;
  tree: GitWorktree;
  selectedBranch?: GitBranch;
  repoStatus?: GitRepoStatus | null;
  onSelectHead: () => void;
  onSelectBranch: (branch: GitBranch) => void;
  onBusy?: (busy: boolean) => void;
  onRefreshAll?: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
  onOpenCreateBranch?: (startPoint?: string) => void;
}

export function GitBranchSidebar({
  overview,
  tree,
  selectedBranch,
  repoStatus,
  onSelectHead,
  onSelectBranch,
  onRefreshAll,
  onBusy,
  showToast,
  onOpenCreateBranch,
}: GitBranchSidebarProps) {
  const { t } = useUiTranslation('git');
  const [branchQuery, setBranchQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<{ local: boolean; remote: boolean }>({
    local: false,
    remote: false,
  });

  // 分支操作弹窗状态
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: GitContextMenuItem[];
  } | null>(null);
  const [renameBranch, setRenameBranch] = useState<string | null>(null);
  const [deleteBranch, setDeleteBranch] = useState<GitBranch | null>(null);
  const [dirtyCheckoutBranch, setDirtyCheckoutBranch] = useState<string | null>(null);
  const [mergeRequest, setMergeRequest] = useState<GitMergeRequest | null>(null);
  const [merging, setMerging] = useState(false);

  const bq = branchQuery.trim().toLowerCase();

  const localBranches = useMemo(
    () =>
      overview.branches.filter(
        (item) => item.kind === 'local' && (!bq || item.name.toLowerCase().includes(bq)),
      ),
    [overview.branches, bq],
  );

  const remoteBranches = useMemo(
    () =>
      overview.branches.filter(
        (item) => item.kind === 'remote' && (!bq || item.name.toLowerCase().includes(bq)),
      ),
    [overview.branches, bq],
  );

  const isLocalCollapsed = bq ? false : collapsedGroups.local;
  const isRemoteCollapsed = bq ? false : collapsedGroups.remote;

  const toggleLocal = useCallback(() => {
    setCollapsedGroups((prev) => ({ ...prev, local: !prev.local }));
  }, []);

  const toggleRemote = useCallback(() => {
    setCollapsedGroups((prev) => ({ ...prev, remote: !prev.remote }));
  }, []);

  const headDisplayName = tree.branch || t('worktree.detached');
  const worktreeMap = useMemo(() => {
    const map = new Map<string, GitWorktree>();
    overview.worktrees.forEach((wt) => {
      map.set(wt.id, wt);
    });
    return map;
  }, [overview.worktrees]);

  const { activeItem, handleMouseEnter, handleMouseLeave, handleScroll } =
    useHoverCard<HoveredBranchData>(400);

  const onBranchEnter = useCallback(
    (branch: GitBranch, el: HTMLElement, wtPath?: string) => {
      handleMouseEnter({ branch, worktreePath: wtPath }, el);
    },
    [handleMouseEnter],
  );

  // 双击分支检出切换
  const handleDoubleClickBranch = useCallback(
    (branch: GitBranch) => {
      if (branch.kind !== 'local') return;
      if (branch.name === tree.branch) return;

      const bridge = getDesktopGitBridge();
      if (!bridge || !tree.path) return;

      if (repoStatus?.isDirty) {
        setDirtyCheckoutBranch(branch.name);
      } else {
        void (async () => {
          try {
            const res = await bridge.checkoutBranch(tree.path, branch.name, false);
            if (!res.success) {
              showToast?.('切换分支失败', 'error', res.stderr);
              return;
            }
            showToast?.(`已切换到分支 ${branch.name}`, 'success');
            onRefreshAll?.();
          } catch (err) {
            showToast?.('切换分支异常', 'error', err instanceof Error ? err.message : String(err));
          }
        })();
      }
    },
    [tree.branch, tree.path, repoStatus?.isDirty, showToast, onRefreshAll],
  );

  // 右键弹出分支操作菜单
  const handleContextMenuBranch = useCallback(
    (branch: GitBranch, e: React.MouseEvent) => {
      const isHead = branch.kind === 'local' && branch.name === tree.branch;
      const bridge = getDesktopGitBridge();
      if (!bridge || !tree.path) return;
      const mergeIntoWorktree = () =>
        setMergeRequest({
          cwd: tree.path,
          direction: 'intoCurrent',
          source: { kind: branch.kind, name: branch.name },
          targetBranch: tree.branch,
        });

      if (branch.kind === 'local') {
        const targetWorktree = branch.worktreeId ? worktreeMap.get(branch.worktreeId) : undefined;
        const targetWorktreeUnavailable = Boolean(
          targetWorktree && targetWorktree.state !== 'ready',
        );
        const mergeCurrentIntoTarget = () => {
          if (!tree.branch) return;
          setMergeRequest({
            cwd: tree.path,
            direction: 'currentIntoTarget',
            source: { kind: 'local', name: tree.branch },
            targetBranch: branch.name,
          });
        };
        const items: GitContextMenuItem[] = [
          {
            label: t('branch.contextSwitch'),
            disabled: isHead,
            onClick: () => handleDoubleClickBranch(branch),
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
            onClick: () => setRenameBranch(branch.name),
          },
          { divider: true, label: '' },
          {
            label: t('branch.contextDelete'),
            disabled: isHead || Boolean(branch.worktreeId),
            danger: true,
            onClick: () => setDeleteBranch(branch),
          },
        ];
        setContextMenu({ x: e.clientX, y: e.clientY, items });
      } else {
        const localTargetName = branch.name.replace(/^[^\/]+\//, '');
        const items: GitContextMenuItem[] = [
          {
            label: t('branch.contextCheckoutRemote'),
            onClick: () => {
              void (async () => {
                const res = await bridge.checkoutBranch(tree.path, localTargetName, false);
                if (!res.success) {
                  showToast?.('检出分支失败', 'error', res.stderr);
                  return;
                }
                showToast?.(`已检出分支 ${localTargetName}`, 'success');
                onRefreshAll?.();
              })();
            },
          },
          {
            label: t('branch.contextMerge'),
            onClick: mergeIntoWorktree,
          },
          { divider: true, label: '' },
          {
            label: t('branch.contextDeleteRemote'),
            danger: true,
            onClick: () => setDeleteBranch(branch),
          },
        ];
        setContextMenu({ x: e.clientX, y: e.clientY, items });
      }
    },
    [tree.branch, tree.path, worktreeMap, t, handleDoubleClickBranch, showToast, onRefreshAll],
  );

  const mergeTargetName = mergeRequest?.targetBranch ?? t('worktree.detached');

  // 执行合并操作
  const handleConfirmMerge = async () => {
    if (!mergeRequest || merging) return;
    const bridge = getDesktopGitBridge();
    if (!bridge) return;

    setMerging(true);
    onBusy?.(true);
    try {
      const res = await bridge.mergeBranch(mergeRequest);
      const branches = { name: mergeRequest.source.name, target: mergeTargetName };
      switch (res.status) {
        case 'merged':
          showToast?.(t('branch.mergeDone', branches));
          break;
        case 'upToDate':
          showToast?.(t('branch.mergeUpToDate', branches));
          break;
        case 'targetChanged':
          showToast?.(t('branch.mergeTargetChanged'), 'error');
          break;
        case 'conflicts':
          showToast?.(t('branch.mergeConflicts', branches), 'error', res.stderr || res.stdout);
          break;
        case 'targetWorktreeDirty':
          showToast?.(
            t('branch.mergeTargetWorktreeDirty', branches),
            'error',
            res.stderr || res.stdout,
          );
          break;
        case 'failed':
          showToast?.(t('branch.mergeFailed'), 'error', res.stderr || res.stdout);
          break;
      }
      onRefreshAll?.();
    } catch (err) {
      showToast?.(
        t('branch.mergeFailed'),
        'error',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setMerging(false);
      onBusy?.(false);
      setMergeRequest(null);
    }
  };

  return (
    <div className="git-branch-sidebar">
      {/* 1. 吸顶分支筛选 */}
      <div className="git-branch-search-box">
        <GitCollapsibleSearch
          label={t('branch.searchPlaceholder')}
          value={branchQuery}
          onValueChange={setBranchQuery}
        />
      </div>

      {/* 2. HEAD 状态卡片 */}
      <GitHeadCard
        branchName={headDisplayName}
        headOid={tree.head}
        isActive={!selectedBranch}
        onSelect={onSelectHead}
      />

      {/* 3. 可折叠分支列表 */}
      <div className="git-branch-list-scroll" onScroll={handleScroll}>
        {localBranches.length === 0 && remoteBranches.length === 0 ? (
          <div className="git-empty-branches">
            <p className="git-empty-title">{t('branch.notFound')}</p>
            <p className="git-empty-desc">{t('branch.notFoundHint')}</p>
          </div>
        ) : (
          <>
            {overview.branches.some((b) => b.kind === 'local') && (
              <GitBranchGroup
                title={t('branch.local')}
                count={localBranches.length}
                isCollapsed={isLocalCollapsed}
                onToggleCollapse={toggleLocal}
                action={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    className="h-6 w-6"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenCreateBranch?.();
                    }}
                    aria-label={t('branch.newBranch')}
                    title={t('branch.newBranch')}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                }
              >
                {localBranches.map((item) => (
                  <GitBranchItem
                    key={item.name}
                    branch={item}
                    isSelected={
                      selectedBranch?.kind === 'local' && selectedBranch.name === item.name
                    }
                    isHead={item.name === tree.branch}
                    worktreePath={
                      item.worktreeId ? worktreeMap.get(item.worktreeId)?.path : undefined
                    }
                    searchQuery={branchQuery}
                    onSelect={onSelectBranch}
                    onDoubleClick={handleDoubleClickBranch}
                    onDelete={
                      tree.path &&
                      getDesktopGitBridge() &&
                      !item.worktreeId &&
                      item.name !== tree.branch
                        ? setDeleteBranch
                        : undefined
                    }
                    onContextMenu={handleContextMenuBranch}
                    onMouseEnter={onBranchEnter}
                    onMouseLeave={handleMouseLeave}
                  />
                ))}
              </GitBranchGroup>
            )}

            {overview.branches.some((b) => b.kind === 'remote') && (
              <div className="mt-2">
                <GitBranchGroup
                  title={t('branch.remote')}
                  count={remoteBranches.length}
                  isCollapsed={isRemoteCollapsed}
                  onToggleCollapse={toggleRemote}
                >
                  {remoteBranches.map((item) => (
                    <GitBranchItem
                      key={item.name}
                      branch={item}
                      isSelected={
                        selectedBranch?.kind === 'remote' && selectedBranch.name === item.name
                      }
                      isHead={false}
                      searchQuery={branchQuery}
                      onSelect={onSelectBranch}
                      onDoubleClick={handleDoubleClickBranch}
                      onDelete={tree.path && getDesktopGitBridge() ? setDeleteBranch : undefined}
                      onContextMenu={handleContextMenuBranch}
                      onMouseEnter={onBranchEnter}
                      onMouseLeave={handleMouseLeave}
                    />
                  ))}
                </GitBranchGroup>
              </div>
            )}
          </>
        )}
      </div>

      {activeItem && (
        <GitBranchHoverCard
          branch={activeItem.item.branch}
          rect={activeItem.rect}
          worktreePath={activeItem.item.worktreePath}
        />
      )}

      {/* 右键上下文菜单 */}
      {contextMenu && (
        <GitContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* 分支重命名对话框 */}
      {renameBranch && (
        <GitRenameBranchModal
          open
          onOpenChange={(o) => !o && setRenameBranch(null)}
          cwd={tree.path}
          oldName={renameBranch}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? (() => {})}
        />
      )}

      {/* 分支删除确认对话框 */}
      {deleteBranch && (
        <GitDeleteBranchModal
          open
          onOpenChange={(o) => !o && setDeleteBranch(null)}
          cwd={tree.path}
          branchName={deleteBranch.name}
          remoteOid={deleteBranch.kind === 'remote' ? deleteBranch.oid : undefined}
          onBusy={onBusy}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? (() => {})}
        />
      )}

      {/* 脏工作区检出确认对话框 */}
      {dirtyCheckoutBranch && (
        <GitCheckoutDirtyModal
          open
          onOpenChange={(o) => !o && setDirtyCheckoutBranch(null)}
          cwd={tree.path}
          targetBranch={dirtyCheckoutBranch}
          onSuccess={() => onRefreshAll?.()}
          showToast={showToast ?? (() => {})}
        />
      )}

      {/* 合并分支确认对话框 */}
      {mergeRequest && (
        <Dialog open onOpenChange={(o) => !merging && !o && setMergeRequest(null)}>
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
                onClick={() => setMergeRequest(null)}
              >
                {t('actions.cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={merging}
                onClick={() => void handleConfirmMerge()}
              >
                {merging ? t('branch.merging') : t('branch.mergeSubmit')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
