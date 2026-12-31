/**
 * @file 展示 Git 工作树 HEAD 卡片与可筛选的分组分支侧栏。
 * @implementation 紧凑列表与树形管理共享筛选排序、检出与合并确认，标签筛选独立于分支命中。
 * @updated 2027-01-01T00:58:00+08:00
 */
import { useCallback, useMemo, useState } from 'react';
import { ArrowDownAZ, Clock, GitCompareArrows, List, ListTree, Plus } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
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
import { SidebarTagsSection } from './sidebar-tags-section';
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
import { AppTooltip } from '@components/ui/tooltip';

export interface GitBranchSidebarProps {
  projectId: string;
  overview: GitOverview;
  tree: GitWorktree;
  selectedBranch?: GitBranch;
  selectedTagName?: string;
  repoStatus?: GitRepoStatus | null;
  onSelectHead: () => void;
  onSelectBranch: (branch: GitBranch) => void;
  onCompareBranch?: (branch: GitBranch) => void;
  onCompareWithDefault?: (branch: GitBranch, defaultBranchName: string) => void;
  onSelectTag?: (tag: GitTag) => void;
  onCompareTag?: (tag: GitTag) => void;
  onOpenCreateTag?: (target?: string) => void;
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
  selectedTagName,
  repoStatus,
  onSelectHead,
  onSelectBranch,
  onCompareBranch,
  onCompareWithDefault,
  onSelectTag,
  onCompareTag,
  onOpenCreateTag,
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
  const [treeView, setTreeView] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState({ local: false, remote: true });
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
  const defaultBranchName = useMemo(
    () =>
      ['main', 'master'].find((c) =>
        overview.branches.some((b) => b.kind === 'local' && b.name === c),
      ),
    [overview.branches],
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
    () => buildBranchTree(localBranches, sortMode, 'local', treeView ? 'tree' : 'list'),
    [localBranches, sortMode, treeView],
  );
  const remoteTree = useMemo(
    () => buildBranchTree(remoteBranches, sortMode, 'remote', treeView ? 'tree' : 'list'),
    [remoteBranches, sortMode, treeView],
  );

  const toggleSortMode = useCallback(() => {
    const next: BranchSortMode = sortMode === 'time' ? 'name' : 'time';
    setSortMode(next);
    writeBranchSortMode(next);
  }, [sortMode]);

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
      <div className="git-branch-search-box">
        <h3>{t('board.branches')}</h3>
        <GitCollapsibleSearch
          label={t('branch.searchPlaceholder')}
          value={branchQuery}
          onValueChange={setBranchQuery}
        />
        <div className="git-branch-tools">
          <AppTooltip content={t(treeView ? 'board.branchList' : 'board.branchTree')}>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t(treeView ? 'board.branchList' : 'board.branchTree')}
              onClick={() => setTreeView((value) => !value)}
            >
              {treeView ? <List aria-hidden="true" /> : <ListTree aria-hidden="true" />}
            </Button>
          </AppTooltip>
          <AppTooltip
            content={t(sortMode === 'time' ? 'branch.sortByTime' : 'branch.sortByName')}
            side="top"
          >
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={toggleSortMode}
              aria-label={t(sortMode === 'time' ? 'branch.sortByTime' : 'branch.sortByName')}
            >
              {sortMode === 'time' ? (
                <Clock className="size-3.5" aria-hidden="true" />
              ) : (
                <ArrowDownAZ className="size-3.5" aria-hidden="true" />
              )}
            </Button>
          </AppTooltip>
          {onOpenCreateBranch && (
            <AppTooltip content={t('branch.newBranch')}>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('branch.newBranch')}
                onClick={() => onOpenCreateBranch()}
              >
                <Plus aria-hidden="true" />
              </Button>
            </AppTooltip>
          )}
        </div>
      </div>

      {/* 回到当前工作树的提交历史 */}
      <GitHeadCard
        branchName={tree.branch}
        headOid={tree.head}
        isActive={!selectedBranch && !selectedTagName}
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
          </>
        )}
        <SidebarTagsSection
          projectId={projectId}
          worktreeId={tree.id}
          searchQuery={bq}
          selectedTagName={selectedTagName}
          onSelectTag={onSelectTag}
          onCompareTag={onCompareTag}
          onOpenCreateTag={onOpenCreateTag ? () => onOpenCreateTag() : undefined}
          showToast={showToast}
        />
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
