/**
 * @file 展示 Git 工作树 HEAD 卡片与可筛选的分组分支侧栏。
 * @implementation 按本地和远端分组分支，支持按最近提交时间/名称排序、远端分支检出到本地及双向合并确认。
 * @updated 2026-12-16T17:55:00-08:00
 */
import { useCallback, useMemo, useState } from 'react';
import { ArrowDownAZ, Clock, Plus } from 'lucide-react';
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
import type { GitMergeRequest, GitRepoStatus } from '@shared/desktop/git';
import { resolveDesktopFilesBridge } from '@/desktop-rpc/files';
import { resolveDesktopGitBridge as getDesktopGitBridge } from '@/desktop-rpc/git';
import { GitContextMenu, type GitContextMenuItem } from '../context-menu';
import { WorktreeRemoveDialog } from './worktree-remove-dialog';
import {
  buildBranchWorktreeMenuItem,
  findOccupiedWorktree,
  resolveBranchWorktreeTab,
  type WorktreeJumpTab,
} from './branch-worktree-actions';
import {
  GitCheckoutDirtyModal,
  GitDeleteBranchModal,
  GitRenameBranchModal,
} from '../branch-dialogs';
import { GitBranchGroup } from './branch-group';
import { buildBranchTree } from './branch-tree';
import { GitBranchTreeNodes } from './branch-tree-nodes';
import { GitHeadCard } from './head-card';
import { useHoverCard } from './use-hover-card';
import { GitBranchHoverCard } from './branch-hover-card';
import { GitCollapsibleSearch } from './collapsible-search';
import {
  readBranchSortMode,
  resolveRemoteCheckoutTarget,
  sortBranches,
  writeBranchSortMode,
  type BranchSortMode,
} from './branch-sort';

interface HoveredBranchData {
  branch: GitBranch;
  worktreePath?: string;
}

export interface GitBranchSidebarProps {
  projectId: string;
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
  onJumpToWorktree?: (worktreeId: string, preferredTab: WorktreeJumpTab) => void;
  onWorktreeRemoved?: (worktreeId: string) => void;
}

export function GitBranchSidebar({
  projectId,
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
  onJumpToWorktree,
  onWorktreeRemoved,
}: GitBranchSidebarProps) {
  const { t } = useUiTranslation('git');
  const [branchQuery, setBranchQuery] = useState('');
  const [sortMode, setSortMode] = useState<BranchSortMode>(readBranchSortMode);
  const [collapsedGroups, setCollapsedGroups] = useState<{ local: boolean; remote: boolean }>({
    local: false,
    remote: false,
  });
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());

  // 分支操作弹窗状态
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: GitContextMenuItem[];
  } | null>(null);
  const [renameBranch, setRenameBranch] = useState<string | null>(null);
  const [deleteBranch, setDeleteBranch] = useState<GitBranch | null>(null);
  const [removeWorktreeTarget, setRemoveWorktreeTarget] = useState<{
    worktree: GitWorktree;
    branchName: string;
  } | null>(null);
  const [dirtyCheckoutTarget, setDirtyCheckoutTarget] = useState<{
    name: string;
    startPoint?: string;
  } | null>(null);
  const [mergeRequest, setMergeRequest] = useState<GitMergeRequest | null>(null);
  const [merging, setMerging] = useState(false);

  const bq = branchQuery.trim().toLowerCase();

  const localBranches = useMemo(
    () =>
      sortBranches(
        overview.branches.filter(
          (item) => item.kind === 'local' && (!bq || item.name.toLowerCase().includes(bq)),
        ),
        sortMode,
      ),
    [overview.branches, bq, sortMode],
  );

  const remoteBranches = useMemo(
    () =>
      sortBranches(
        overview.branches.filter(
          (item) => item.kind === 'remote' && (!bq || item.name.toLowerCase().includes(bq)),
        ),
        sortMode,
      ),
    [overview.branches, bq, sortMode],
  );

  const localTree = useMemo(
    () => buildBranchTree(localBranches, sortMode, 'local'),
    [localBranches, sortMode],
  );
  const remoteTree = useMemo(
    () => buildBranchTree(remoteBranches, sortMode, 'remote'),
    [remoteBranches, sortMode],
  );

  const toggleSortMode = useCallback(() => {
    setSortMode((prev) => {
      const next: BranchSortMode = prev === 'time' ? 'name' : 'time';
      writeBranchSortMode(next);
      return next;
    });
  }, []);

  const isLocalCollapsed = bq ? false : collapsedGroups.local;
  const isRemoteCollapsed = bq ? false : collapsedGroups.remote;

  const toggleLocal = useCallback(() => {
    setCollapsedGroups((prev) => ({ ...prev, local: !prev.local }));
  }, []);

  const toggleRemote = useCallback(() => {
    setCollapsedGroups((prev) => ({ ...prev, remote: !prev.remote }));
  }, []);

  const toggleFolder = useCallback((folderKey: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderKey)) next.delete(folderKey);
      else next.add(folderKey);
      return next;
    });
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

  // 检出本地或远端分支（远端分支自动推导本地名并建立跟踪）
  const handleCheckoutBranch = useCallback(
    (branch: GitBranch) => {
      const isRemote = branch.kind === 'remote';
      const targetName = isRemote ? resolveRemoteCheckoutTarget(branch.name) : branch.name;
      const startPoint = isRemote ? branch.name : undefined;
      if (targetName === tree.branch) return;

      const occupied = findOccupiedWorktree(branch, tree.id, overview.worktrees);
      if (occupied && onJumpToWorktree) {
        onJumpToWorktree(occupied.id, resolveBranchWorktreeTab(occupied));
        return;
      }

      const bridge = getDesktopGitBridge();
      if (!bridge || !tree.path) return;

      if (repoStatus?.isDirty) {
        setDirtyCheckoutTarget({ name: targetName, startPoint });
      } else {
        void (async () => {
          try {
            const res = await bridge.checkoutBranch(tree.path, targetName, false, startPoint);
            if (!res.success) {
              showToast?.(isRemote ? '检出分支失败' : '切换分支失败', 'error', res.stderr);
              return;
            }
            showToast?.(
              isRemote ? `已检出分支 ${targetName}` : `已切换到分支 ${targetName}`,
              'success',
            );
            onRefreshAll?.();
          } catch (err) {
            showToast?.('切换分支异常', 'error', err instanceof Error ? err.message : String(err));
          }
        })();
      }
    },
    [
      tree.id,
      tree.branch,
      tree.path,
      overview.worktrees,
      onJumpToWorktree,
      repoStatus?.isDirty,
      showToast,
      onRefreshAll,
    ],
  );

  // 右键弹出分支操作菜单
  const handleContextMenuBranch = useCallback(
    (branch: GitBranch, e: React.MouseEvent) => {
      const isHead = branch.kind === 'local' && branch.name === tree.branch;
      const bridge = getDesktopGitBridge();
      const canUseDesktopGit = Boolean(bridge && tree.path);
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
        const filesBridge = resolveDesktopFilesBridge();
        const worktreeMenuItem = buildBranchWorktreeMenuItem({
          branch,
          worktree: targetWorktree,
          canOpenDirectory: Boolean(filesBridge),
          t,
          onJumpToWorktree: (worktreeId, preferredTab) =>
            onJumpToWorktree?.(worktreeId, preferredTab),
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
            setRemoveWorktreeTarget({ worktree: wt, branchName: targetBranch.name }),
        });
        if (!canUseDesktopGit) {
          if (!worktreeMenuItem) return;
          setContextMenu({ x: e.clientX, y: e.clientY, items: [worktreeMenuItem] });
          return;
        }
        const items: GitContextMenuItem[] = [
          {
            label: t('branch.contextSwitch'),
            disabled: isHead,
            onClick: () => handleCheckoutBranch(branch),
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
            onClick: () => setDeleteBranch(branch),
          },
        ];
        setContextMenu({ x: e.clientX, y: e.clientY, items });
      } else {
        if (!canUseDesktopGit) return;
        const isSameAsHead = resolveRemoteCheckoutTarget(branch.name) === tree.branch;
        const items: GitContextMenuItem[] = [
          {
            label: t('branch.contextCheckoutRemote'),
            disabled: isSameAsHead,
            onClick: () => handleCheckoutBranch(branch),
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
    [
      projectId,
      tree.branch,
      tree.path,
      worktreeMap,
      t,
      handleCheckoutBranch,
      onJumpToWorktree,
      showToast,
    ],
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
      {/* 1. 吸顶分支筛选与排序切换 */}
      <div className="git-branch-search-box flex items-center gap-1.5">
        <div className="min-w-0 flex-1">
          <GitCollapsibleSearch
            label={t('branch.searchPlaceholder')}
            value={branchQuery}
            onValueChange={setBranchQuery}
          />
        </div>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-7 shrink-0 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
          onClick={toggleSortMode}
          aria-label={t(sortMode === 'time' ? 'branch.sortByTime' : 'branch.sortByName')}
          title={t(sortMode === 'time' ? 'branch.sortByTime' : 'branch.sortByName')}
        >
          {sortMode === 'time' ? (
            <Clock className="size-3.5" aria-hidden="true" />
          ) : (
            <ArrowDownAZ className="size-3.5" aria-hidden="true" />
          )}
          <span>{t(sortMode === 'time' ? 'branch.sortTimeLabel' : 'branch.sortNameLabel')}</span>
        </Button>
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
                <GitBranchTreeNodes
                  nodes={localTree}
                  collapsedFolders={collapsedFolders}
                  forceExpand={Boolean(bq)}
                  searchQuery={branchQuery}
                  onToggleFolder={toggleFolder}
                  isSelected={(item) =>
                    selectedBranch?.kind === 'local' && selectedBranch.name === item.name
                  }
                  isHead={(item) => item.name === tree.branch}
                  getWorktreePath={(item) =>
                    item.worktreeId ? worktreeMap.get(item.worktreeId)?.path : undefined
                  }
                  onSelect={onSelectBranch}
                  onDoubleClick={handleCheckoutBranch}
                  getOnCheckout={(item) =>
                    tree.path && getDesktopGitBridge() && item.name !== tree.branch
                      ? handleCheckoutBranch
                      : undefined
                  }
                  getOnDelete={(item) =>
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
                  <GitBranchTreeNodes
                    nodes={remoteTree}
                    collapsedFolders={collapsedFolders}
                    forceExpand={Boolean(bq)}
                    searchQuery={branchQuery}
                    onToggleFolder={toggleFolder}
                    isSelected={(item) =>
                      selectedBranch?.kind === 'remote' && selectedBranch.name === item.name
                    }
                    isHead={() => false}
                    onSelect={onSelectBranch}
                    onDoubleClick={handleCheckoutBranch}
                    getOnCheckout={(item) =>
                      tree.path &&
                      getDesktopGitBridge() &&
                      resolveRemoteCheckoutTarget(item.name) !== tree.branch
                        ? handleCheckoutBranch
                        : undefined
                    }
                    getOnDelete={() =>
                      tree.path && getDesktopGitBridge() ? setDeleteBranch : undefined
                    }
                    onContextMenu={handleContextMenuBranch}
                    onMouseEnter={onBranchEnter}
                    onMouseLeave={handleMouseLeave}
                  />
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
          ahead={activeItem.item.branch.ahead}
          behind={activeItem.item.branch.behind}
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

      {/* 工作树删除/回收确认对话框 */}
      {removeWorktreeTarget && (
        <WorktreeRemoveDialog
          key={removeWorktreeTarget.worktree.id}
          open
          projectId={projectId}
          worktree={removeWorktreeTarget.worktree}
          branchName={removeWorktreeTarget.branchName}
          mainHeadBranch={overview.worktrees.find((wt) => wt.scope === 'project')?.branch ?? null}
          onOpenChange={(o) => !o && setRemoveWorktreeTarget(null)}
          onRemoved={(worktreeId) => {
            onWorktreeRemoved?.(worktreeId);
            onRefreshAll?.();
          }}
          onBusy={onBusy}
          showToast={showToast}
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
      {dirtyCheckoutTarget && (
        <GitCheckoutDirtyModal
          open
          onOpenChange={(o) => !o && setDirtyCheckoutTarget(null)}
          cwd={tree.path}
          targetBranch={dirtyCheckoutTarget.name}
          startPoint={dirtyCheckoutTarget.startPoint}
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
