/**
 * @file 展示 Git 工作树 HEAD 卡片与可筛选的分组分支侧栏。
 * @implementation 按本地和远端分组分支，支持按最近提交时间/名称排序、远端分支检出到本地及双向合并确认。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { useCallback, useMemo, useState } from 'react';
import { ArrowDownAZ, Clock, GitCompareArrows, Plus } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useGitTagDelete } from '@/use-query/git/use-git-tag-delete';
import { useGitTags } from '@/use-query/git/use-git-tags';
import type { GitBranch, GitOverview, GitTag, GitWorktree } from '@shared/git/git-workbench';
import type { GitMergeRequest, GitRepoStatus } from '@shared/desktop/git';
import { resolveDesktopGitBridge as getDesktopGitBridge } from '@/desktop-rpc/git';
import type { GitContextMenuItem } from '../context-menu';
import {
  findOccupiedWorktree,
  resolveBranchWorktreeTab,
  type WorktreeJumpTab,
} from './branch-worktree-actions';
import { GitBranchGroup } from './branch-group';
import { buildBranchTree } from './branch-tree';
import { GitBranchTreeNodes } from './branch-tree-nodes';
import { GitHeadCard } from './head-card';
import { TagListSection } from './tag-list-section';
import { useHoverCard } from './use-hover-card';
import {
  buildBranchContextMenuItems,
  GitBranchSidebarOverlays,
  type HoveredBranchData,
} from './branch-sidebar-overlays';
import { GitCollapsibleSearch } from './collapsible-search';
import {
  readBranchSortMode,
  resolveRemoteCheckoutTarget,
  sortBranches,
  writeBranchSortMode,
  type BranchSortMode,
} from './branch-sort';

export interface GitBranchSidebarProps {
  projectId: string;
  overview: GitOverview;
  tree: GitWorktree;
  selectedBranch?: GitBranch;
  repoStatus?: GitRepoStatus | null;
  onSelectHead: () => void;
  onSelectBranch: (branch: GitBranch) => void;
  onCompareBranch?: (branch: GitBranch) => void;
  onCompareWithDefault?: (branch: GitBranch, defaultBranchName: string) => void;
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
  onCompareBranch,
  onCompareWithDefault,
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
  const [collapsedGroups, setCollapsedGroups] = useState({ local: false, remote: false });
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const tagsQuery = useGitTags(projectId, tree.id);
  const deleteTagMutation = useGitTagDelete(projectId, tree.id);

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
  const defaultBranchName = useMemo(
    () =>
      ['main', 'master'].find((c) =>
        overview.branches.some((b) => b.kind === 'local' && b.name === c),
      ),
    [overview.branches],
  );
  const filteredTags = useMemo(
    () => (tagsQuery.data ?? []).filter((tag) => !bq || tag.name.toLowerCase().includes(bq)),
    [tagsQuery.data, bq],
  );
  const handleDeleteTag = useCallback(
    (tag: GitTag) =>
      deleteTagMutation.mutate(
        { name: tag.name },
        {
          onSuccess: () => showToast?.(t('tags.deleted', { name: tag.name }), 'success'),
          onError: (err) =>
            showToast?.(
              t('tags.deleteFailed'),
              'error',
              err instanceof Error ? err.message : String(err),
            ),
        },
      ),
    [deleteTagMutation, showToast, t],
  );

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

  const canDesktopGit = Boolean(tree.path && getDesktopGitBridge());
  const selectedLocalName = selectedBranch?.kind === 'local' ? selectedBranch.name : undefined;
  const selectedRemoteName = selectedBranch?.kind === 'remote' ? selectedBranch.name : undefined;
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
              showToast?.(
                t(isRemote ? 'branch.checkoutFailed' : 'branch.switchFailed'),
                'error',
                res.stderr,
              );
              return;
            }
            showToast?.(
              t(isRemote ? 'branch.checkoutDone' : 'branch.switchDone', { name: targetName }),
              'success',
            );
            onRefreshAll?.();
          } catch (err) {
            showToast?.(
              t('branch.switchError'),
              'error',
              err instanceof Error ? err.message : String(err),
            );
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
      t,
    ],
  );

  // 右键弹出分支操作菜单
  const handleContextMenuBranch = useCallback(
    (branch: GitBranch, e: React.MouseEvent) => {
      const baseItems =
        buildBranchContextMenuItems({
          branch,
          tree,
          projectId,
          worktreeMap,
          t,
          onCheckoutBranch: handleCheckoutBranch,
          onRequestMerge: setMergeRequest,
          onRequestRename: setRenameBranch,
          onRequestDelete: setDeleteBranch,
          onRequestRemoveWorktree: setRemoveWorktreeTarget,
          onJumpToWorktree,
          showToast,
        }) ?? [];
      const canCompare = Boolean(onCompareBranch && branch.name !== tree.branch);
      const canCompareDefault = Boolean(
        onCompareWithDefault && defaultBranchName && branch.name !== defaultBranchName,
      );
      const compareItems: GitContextMenuItem[] = [];
      if (canCompare) {
        compareItems.push({
          label: t('compare.withHead'),
          icon: GitCompareArrows,
          onClick: () => onCompareBranch?.(branch),
        });
      }
      if (canCompareDefault && defaultBranchName) {
        compareItems.push({
          label: t('compare.withDefaultBranch', { branch: defaultBranchName }),
          icon: GitCompareArrows,
          onClick: () => onCompareWithDefault?.(branch, defaultBranchName),
        });
      }
      const items: GitContextMenuItem[] =
        compareItems.length > 0
          ? [
              ...compareItems,
              ...(baseItems.length > 0 ? [{ divider: true, label: '' }] : []),
              ...baseItems,
            ]
          : baseItems;
      if (items.length > 0) {
        setContextMenu({ x: e.clientX, y: e.clientY, items });
      }
    },
    [
      projectId,
      tree,
      worktreeMap,
      t,
      handleCheckoutBranch,
      onJumpToWorktree,
      onCompareBranch,
      onCompareWithDefault,
      defaultBranchName,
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
          className="h-7 shrink-0 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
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
                  scope="local"
                  nodes={localTree}
                  collapsedFolders={collapsedFolders}
                  forceExpand={Boolean(bq)}
                  searchQuery={branchQuery}
                  selectedBranchName={selectedLocalName}
                  headBranchName={tree.branch}
                  worktreeMap={worktreeMap}
                  canDesktopGit={canDesktopGit}
                  onToggleFolder={toggleFolder}
                  onSelect={onSelectBranch}
                  onDoubleClick={handleCheckoutBranch}
                  onCheckout={handleCheckoutBranch}
                  onDelete={setDeleteBranch}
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
                    scope="remote"
                    nodes={remoteTree}
                    collapsedFolders={collapsedFolders}
                    forceExpand={Boolean(bq)}
                    searchQuery={branchQuery}
                    selectedBranchName={selectedRemoteName}
                    headBranchName={tree.branch}
                    canDesktopGit={canDesktopGit}
                    onToggleFolder={toggleFolder}
                    onSelect={onSelectBranch}
                    onDoubleClick={handleCheckoutBranch}
                    onCheckout={handleCheckoutBranch}
                    onDelete={setDeleteBranch}
                    onContextMenu={handleContextMenuBranch}
                    onMouseEnter={onBranchEnter}
                    onMouseLeave={handleMouseLeave}
                  />
                </GitBranchGroup>
              </div>
            )}
            {filteredTags.length > 0 || !bq ? (
              <div className="mt-2 border-t border-border/60 pt-2">
                <TagListSection
                  tags={filteredTags}
                  deletingTagName={
                    deleteTagMutation.isPending ? deleteTagMutation.variables?.name : undefined
                  }
                  onDelete={handleDeleteTag}
                />
              </div>
            ) : null}
          </>
        )}
      </div>

      <GitBranchSidebarOverlays
        projectId={projectId}
        overview={overview}
        tree={tree}
        activeItem={activeItem}
        contextMenu={contextMenu}
        onCloseContextMenu={() => setContextMenu(null)}
        renameBranch={renameBranch}
        onCloseRenameBranch={() => setRenameBranch(null)}
        removeWorktreeTarget={removeWorktreeTarget}
        onCloseRemoveWorktree={() => setRemoveWorktreeTarget(null)}
        deleteBranch={deleteBranch}
        onCloseDeleteBranch={() => setDeleteBranch(null)}
        dirtyCheckoutTarget={dirtyCheckoutTarget}
        onCloseDirtyCheckout={() => setDirtyCheckoutTarget(null)}
        mergeRequest={mergeRequest}
        mergeTargetName={mergeTargetName}
        merging={merging}
        onCloseMergeRequest={() => setMergeRequest(null)}
        onConfirmMerge={() => void handleConfirmMerge()}
        onBusy={onBusy}
        onRefreshAll={onRefreshAll}
        showToast={showToast}
        onWorktreeRemoved={onWorktreeRemoved}
      />
    </div>
  );
}
