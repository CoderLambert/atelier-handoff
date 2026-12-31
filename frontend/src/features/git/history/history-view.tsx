/**
 * @file 组合 Git 分支侧栏、提交筛选工具栏、提交历史列表与差异详情。
 * @implementation 协调提交选择、分支导航、筛选与审查，切换布局保留列表和详情实例。
 * @updated 2027-01-01T00:51:21+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CompactBranchPicker } from './compact-branch-picker';
import { useUiTranslation } from '@/i18n';
import { useGitHistory } from '@/use-query/git/use-git-history';
import { useGitTags } from '@/use-query/git/use-git-tags';
import type {
  GitBranch,
  GitCommit,
  GitOverview,
  GitTag,
  GitWorktree,
} from '@shared/git/git-workbench';
import type { GitRepoStatus } from '@shared/desktop/git';
import type { GitContextMenuItem } from '../context-menu';
import { GitBranchSidebar } from './branch-sidebar';
import type { WorktreeJumpTab } from './branch-worktree-actions';
import { GitCommitList } from './commit-list';
import { GitCommitToolbar } from './commit-toolbar';
import { GitCommitDetailPane, type GitCommitDetailCompareTarget } from './commit-detail-pane';
import { buildCommitContextMenuItems, GitHistoryViewOverlays } from './history-view-overlays';
import { useGitCommitFilters } from './use-commit-filters';
import type { QuoteGitCode } from '../code-selection';
import { quoteSelectedCommit } from './quote-selected-commit';
import type { GitOpenFile } from '../open-file';
import { GitQueryFeedback } from '../views';

export interface GitHistoryViewProps {
  onQuoteCode?: QuoteGitCode;
  projectId: string;
  overview: GitOverview;
  tree: GitWorktree;
  commitRequest?: {
    readonly oid: string;
    readonly seq: number;
  };
  latestCommitRequest?: {
    readonly oid: string;
    readonly seq: number;
  };
  onOpenFile: (file: GitOpenFile) => void;
  diffRenderer?: (
    commitOid: string,
    commitInfo?: GitCommit,
    onClose?: () => void,
  ) => React.ReactNode;
  feedbackRenderer?: (error?: unknown, retry?: () => void) => React.ReactNode;
  onBusy?: (busy: boolean) => void;
  onRefreshAll?: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
  repoStatus?: GitRepoStatus | null;
  onJumpToWorktree?: (worktreeId: string, preferredTab: WorktreeJumpTab) => void;
  onWorktreeRemoved?: (worktreeId: string) => void;
}

const defaultFeedbackRenderer = (error?: unknown, retry?: () => void) => (
  <GitQueryFeedback error={error} retry={retry ?? (() => {})} />
);

export function GitHistoryView({
  onQuoteCode,
  projectId,
  overview,
  tree,
  commitRequest,
  latestCommitRequest,
  onOpenFile,
  diffRenderer,
  feedbackRenderer = defaultFeedbackRenderer,
  onRefreshAll,
  onBusy,
  showToast,
  repoStatus,
  onJumpToWorktree,
  onWorktreeRemoved,
}: GitHistoryViewProps) {
  const { t, locale } = useUiTranslation('git');
  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const [ref, selectRef] = useState<GitBranch>();
  const [selection, selectCommit] = useState<GitCommit>();
  const [requestedCommitOid, setRequestedCommitOid] = useState<string | undefined>(
    commitRequest?.oid ?? latestCommitRequest?.oid,
  );
  const lastHandledCommitSeq = useRef(commitRequest?.seq ?? 0);
  const lastHandledLatestSeq = useRef(latestCommitRequest?.seq ?? 0);
  const detailPane = useRef<HTMLDivElement>(null);
  const detailTrigger = useRef<HTMLElement>(null);
  const [isDetailFullscreen, setIsDetailFullscreen] = useState(false);
  const [compareTarget, setCompareTarget] = useState<GitCommitDetailCompareTarget | null>(null);
  const [comparePickerOpen, setComparePickerOpen] = useState(false);
  const [selectedTagName, setSelectedTagName] = useState<string | undefined>(undefined);
  const [createTagState, setCreateTagState] = useState<{
    open: boolean;
    targetRef?: string;
    targetSubject?: string;
  }>({ open: false });
  const tagsQuery = useGitTags(projectId, tree.id);

  // 快捷操作菜单与弹窗状态
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: GitContextMenuItem[];
  } | null>(null);
  const [createBranchState, setCreateBranchState] = useState<{
    open: boolean;
    startPoint?: string;
  }>({ open: false });
  const [resetState, setResetState] = useState<{
    open: boolean;
    commitHash: string;
    commitSubject?: string;
  } | null>(null);
  const [revertState, setRevertState] = useState<{
    open: boolean;
    commitHash: string;
    commitSubject?: string;
  } | null>(null);
  const [cherryPickState, setCherryPickState] = useState<{
    open: boolean;
    commitHash: string;
    commitSubject?: string;
  } | null>(null);

  // 提交历史检索与筛选状态
  const {
    searchInput,
    setSearchInput,
    debouncedSearch,
    authorFilter,
    setAuthorFilter,
    timeFilter,
    setTimeFilter,
    hasActiveFilters,
    resetFilters,
    filters,
  } = useGitCommitFilters();

  const branch =
    ref && overview.branches.find((item) => item.kind === ref.kind && item.name === ref.name);
  const anchor = branch?.oid ?? tree.head ?? undefined;
  const commit = selection?.oid ?? requestedCommitOid;
  useEffect(() => {
    if (!commitRequest || commitRequest.seq <= lastHandledCommitSeq.current) return;
    lastHandledCommitSeq.current = commitRequest.seq;
    setIsDetailFullscreen(false);
    setCompareTarget(null);
    selectCommit(undefined);
    setRequestedCommitOid(commitRequest.oid);
  }, [commitRequest]);
  useEffect(() => {
    if (!latestCommitRequest || latestCommitRequest.seq <= lastHandledLatestSeq.current) return;
    lastHandledLatestSeq.current = latestCommitRequest.seq;
    setIsDetailFullscreen(false);
    setCompareTarget(null);
    selectRef(undefined);
    selectCommit(undefined);
    setRequestedCommitOid(latestCommitRequest.oid);
  }, [latestCommitRequest]);
  useEffect(() => {
    if (commit) detailPane.current?.focus({ preventScroll: true });
  }, [commit]);

  const history = useGitHistory(projectId, anchor, filters);
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit' }),
    [locale],
  );

  // 展开全部分页的原始提交与作者列表
  const allCommits = useMemo(
    () => history.data?.pages.flatMap(({ items }) => items) ?? [],
    [history.data],
  );
  const requestedHistory = useGitHistory(projectId, requestedCommitOid);
  const requested = requestedHistory.data?.pages[0]?.items[0];
  useEffect(() => {
    if (!requestedCommitOid) return;
    const matched = allCommits.find((item) => item.oid === requestedCommitOid) ?? requested;
    if (matched?.oid === requestedCommitOid) {
      selectCommit(matched);
      setRequestedCommitOid(undefined);
    }
  }, [allCommits, requestedCommitOid, requested]);

  // 客户端双重保障过滤：防止网络滞后或并发未结算时显示无关提交
  const visibleCommits = useMemo(() => {
    const query = (debouncedSearch || searchInput).trim().toLowerCase();
    if (!query && authorFilter === 'all') return allCommits;

    return allCommits.filter((item) => {
      if (query) {
        const matchSubject = item.subject.toLowerCase().includes(query);
        const matchAuthor = item.author.toLowerCase().includes(query);
        const matchOid = item.oid.toLowerCase().includes(query);
        if (!matchSubject && !matchAuthor && !matchOid) return false;
      }
      if (
        authorFilter !== 'all' &&
        !item.author.toLowerCase().includes(authorFilter.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [allCommits, debouncedSearch, searchInput, authorFilter]);

  const allAuthors = useMemo(() => {
    const set = new Set<string>();
    history.data?.pages.forEach((page) => {
      page.authors?.forEach((a) => set.add(a));
      page.items.forEach((c) => set.add(c.author));
    });
    return Array.from(set).sort();
  }, [history.data]);

  const totalCount = hasActiveFilters
    ? (history.data?.pages[0]?.totalCount ?? visibleCommits.length)
    : (history.data?.pages[0]?.totalCount ?? allCommits.length);

  const handleSelectHead = useCallback(() => {
    setIsDetailFullscreen(false);
    setCompareTarget(null);
    selectRef(undefined);
    selectCommit(undefined);
    setSelectedTagName(undefined);
    setRequestedCommitOid(undefined);
  }, []);

  const handleSelectBranch = useCallback((b: GitBranch) => {
    setIsDetailFullscreen(false);
    setCompareTarget(null);
    selectRef(b);
    selectCommit(undefined);
    setSelectedTagName(undefined);
    setRequestedCommitOid(undefined);
  }, []);

  const handleSelectCommit = useCallback(
    (oid: string) => {
      const item = visibleCommits.find((entry) => entry.oid === oid);
      if (!item) return;
      detailTrigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setCompareTarget(null);
      setSelectedTagName(undefined);
      setRequestedCommitOid(undefined);
      selectCommit(item);
    },
    [visibleCommits],
  );
  const handleCloseDetail = () => {
    const panel = detailPane.current?.closest('.git-history-split');
    const trigger = detailTrigger.current;
    const fallback = panel?.querySelector<HTMLElement>(
      '.git-commit-main[aria-pressed="true"],.git-commit-compare[aria-expanded="true"]',
    );

    setIsDetailFullscreen(false);
    setCompareTarget(null);
    setSelectedTagName(undefined);
    selectCommit(undefined);
    setRequestedCommitOid(undefined);
    window.requestAnimationFrame(() => {
      const target = trigger?.isConnected && trigger.getClientRects().length ? trigger : fallback;
      (target ?? panel?.querySelector<HTMLElement>('.git-history-search input'))?.focus({
        preventScroll: true,
      });
    });
  };
  const handleCompareBranch = useCallback(
    (target: GitBranch) => {
      const headRef = tree.branch ?? 'HEAD';
      if (target.name === headRef) return;
      detailTrigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      selectCommit(undefined);
      setRequestedCommitOid(undefined);
      setCompareTarget({ baseRef: target.name, headRef });
    },
    [tree.branch],
  );
  const handleCompareWithDefault = useCallback((target: GitBranch, defaultBranchName: string) => {
    if (target.name === defaultBranchName) return;
    detailTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    selectCommit(undefined);
    setRequestedCommitOid(undefined);
    setCompareTarget({ baseRef: defaultBranchName, headRef: target.name });
  }, []);
  const handleSwapCompare = useCallback(() => {
    setCompareTarget((prev) => (prev ? { baseRef: prev.headRef, headRef: prev.baseRef } : prev));
  }, []);
  const handleConfirmCompare = useCallback((pair: GitCommitDetailCompareTarget) => {
    detailTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    selectCommit(undefined);
    setSelectedTagName(undefined);
    setRequestedCommitOid(undefined);
    setCompareTarget(pair);
  }, []);
  const handleSelectTag = (tag: GitTag) => {
    detailTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCompareTarget(null);
    setSelectedTagName(tag.name);
    const oid = tag.targetOid ?? tag.oid;
    const matched = allCommits.find((entry) => entry.oid === oid);
    selectCommit(matched);
    setRequestedCommitOid(matched ? undefined : oid);
  };
  const handleCompareTag = useCallback(
    (tag: GitTag) => {
      const headRef = tree.branch ?? 'HEAD';
      detailTrigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      selectCommit(undefined);
      setSelectedTagName(undefined);
      setRequestedCommitOid(undefined);
      setCompareTarget({ baseRef: tag.name, headRef });
    },
    [tree.branch],
  );

  const handleFetchNextPage = useCallback(() => {
    void history.fetchNextPage();
  }, [history]);

  // 提交行右键快捷菜单
  const handleContextMenuCommit = useCallback(
    (commitItem: GitCommit, e: React.MouseEvent) => {
      const toModal = (c: GitCommit) => ({
        open: true,
        commitHash: c.oid,
        commitSubject: c.subject,
      });
      const items = buildCommitContextMenuItems(
        commitItem,
        {
          createBranch: t('commit.menuCreateBranch'),
          createTag: t('tags.menuCreateAtCommit'),
          reset: t('commit.menuReset'),
          revert: t('commit.menuRevert'),
          cherryPick: t('commit.menuCherryPick'),
          copyHash: t('commit.menuCopyHash'),
        },
        {
          onCreateBranch: (c) => setCreateBranchState({ open: true, startPoint: c.oid }),
          onCreateTag: (c) =>
            setCreateTagState({ open: true, targetRef: c.oid, targetSubject: c.subject }),
          onReset: (c) => setResetState(toModal(c)),
          onRevert: (c) => setRevertState(toModal(c)),
          onCherryPick: (c) => setCherryPickState(toModal(c)),
          onCopyHash: (c) => {
            void navigator.clipboard.writeText(c.oid);
            showToast?.(t('history.hashCopied'), 'success');
          },
        },
      );
      setContextMenu({ x: e.clientX, y: e.clientY, items });
    },
    [t, showToast],
  );

  function dismissPicker<Args extends unknown[]>(action: (...args: Args) => void) {
    return (...args: Args) => {
      setBranchPickerOpen(false);
      action(...args);
    };
  }
  const sidebar = (
    <GitBranchSidebar
      projectId={projectId}
      overview={overview}
      tree={tree}
      selectedBranch={branch}
      selectedTagName={selectedTagName}
      repoStatus={repoStatus}
      onSelectHead={dismissPicker(handleSelectHead)}
      onSelectBranch={dismissPicker(handleSelectBranch)}
      onCompareBranch={dismissPicker(handleCompareBranch)}
      onCompareWithDefault={dismissPicker(handleCompareWithDefault)}
      onSelectTag={dismissPicker(handleSelectTag)}
      onCompareTag={dismissPicker(handleCompareTag)}
      onOpenCreateTag={(targetRef) => {
        setBranchPickerOpen(false);
        setCreateTagState({ open: true, targetRef });
      }}
      onRefreshAll={onRefreshAll}
      onBusy={onBusy}
      showToast={showToast}
      onOpenCreateBranch={(startPoint) => {
        setBranchPickerOpen(false);
        setCreateBranchState({ open: true, startPoint });
      }}
      onJumpToWorktree={onJumpToWorktree}
      onWorktreeRemoved={onWorktreeRemoved}
    />
  );
  const isReviewing = Boolean(commit || compareTarget);
  return (
    <div
      className="git-split git-history-split"
      data-reviewing={isReviewing}
      data-detail-fullscreen={isReviewing && isDetailFullscreen ? 'true' : undefined}
    >
      {sidebar}
      <div className="git-history">
        <div className="git-history-body">
          <div className={`git-history-commits-pane ${isReviewing ? 'with-detail' : 'full-width'}`}>
            <GitCommitToolbar
              branchPicker={
                <CompactBranchPicker
                  open={branchPickerOpen}
                  onOpenChange={setBranchPickerOpen}
                  branchName={branch?.name ?? tree.branch}
                >
                  {sidebar}
                </CompactBranchPicker>
              }
              currentBranchName={branch?.name ?? t('branch.head')}
              totalCount={totalCount}
              authors={allAuthors}
              searchInput={searchInput}
              onSearchInputChange={setSearchInput}
              authorFilter={authorFilter}
              onAuthorFilterChange={setAuthorFilter}
              timeFilter={timeFilter}
              onTimeFilterChange={setTimeFilter}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={resetFilters}
              onOpenCompare={() => setComparePickerOpen(true)}
            />

            {anchor && (!history.data || (history.error && !history.isFetchNextPageError)) ? (
              feedbackRenderer(history.error, () => void history.refetch())
            ) : (
              <GitCommitList
                commits={visibleCommits}
                selectedCommitOid={commit}
                onSelectCommit={handleSelectCommit}
                searchHighlightQuery={searchInput || debouncedSearch}
                hasActiveFilters={hasActiveFilters}
                dateFormat={dateFormat}
                hasNextPage={history.hasNextPage}
                isFetchingNextPage={history.isFetchingNextPage}
                isFetchNextPageError={history.isFetchNextPageError}
                onFetchNextPage={handleFetchNextPage}
                onContextMenuCommit={handleContextMenuCommit}
              />
            )}
          </div>

          {/* 选中提交或分支对比的差异详情 */}
          {compareTarget ? (
            <div ref={detailPane} className="git-history-detail-pane" tabIndex={-1}>
              <GitCommitDetailPane
                key={`compare:${compareTarget.baseRef}...${compareTarget.headRef}`}
                projectId={projectId}
                worktreeId={tree.id}
                onOpenFile={onOpenFile}
                commitOid={tree.head ?? ''}
                compare={compareTarget}
                onSwapCompare={handleSwapCompare}
                isFullscreen={isDetailFullscreen}
                onToggleFullscreen={() => setIsDetailFullscreen((prev) => !prev)}
                onExitFullscreen={() => setIsDetailFullscreen(false)}
                onClose={handleCloseDetail}
                showToast={showToast}
              />
            </div>
          ) : (
            commit && (
              <div ref={detailPane} className="git-history-detail-pane" tabIndex={-1}>
                {diffRenderer ? (
                  diffRenderer(commit, selection, handleCloseDetail)
                ) : (
                  <GitCommitDetailPane
                    key={commit}
                    projectId={projectId}
                    worktreeId={tree.id}
                    onOpenFile={onOpenFile}
                    commitOid={commit}
                    commitInfo={selection}
                    onAskCommit={
                      selection &&
                      ((stats) => {
                        const result = quoteSelectedCommit(
                          projectId,
                          overview.worktrees.find((item) => item.scope === 'project') ?? tree,
                          commit,
                          selection,
                          stats,
                          onQuoteCode,
                        );
                        showToast?.(t(result.key), result.type);
                      })
                    }
                    isFullscreen={isDetailFullscreen}
                    onToggleFullscreen={() => setIsDetailFullscreen((prev) => !prev)}
                    onExitFullscreen={() => setIsDetailFullscreen(false)}
                    onClose={handleCloseDetail}
                    showToast={showToast}
                  />
                )}
              </div>
            )
          )}
        </div>
      </div>

      <GitHistoryViewOverlays
        projectId={projectId}
        tree={tree}
        branches={overview.branches}
        tags={tagsQuery.data ?? []}
        contextMenu={contextMenu}
        onCloseContextMenu={() => setContextMenu(null)}
        createBranchState={createBranchState}
        onCreateBranchOpenChange={(open) => setCreateBranchState((prev) => ({ ...prev, open }))}
        resetState={resetState}
        onCloseReset={() => setResetState(null)}
        revertState={revertState}
        onCloseRevert={() => setRevertState(null)}
        cherryPickState={cherryPickState}
        onCloseCherryPick={() => setCherryPickState(null)}
        comparePickerOpen={comparePickerOpen}
        onComparePickerOpenChange={setComparePickerOpen}
        compareTarget={compareTarget}
        onConfirmCompare={handleConfirmCompare}
        createTagState={createTagState}
        onCreateTagOpenChange={(open) => setCreateTagState((prev) => ({ ...prev, open }))}
        onRefreshAll={onRefreshAll}
        showToast={showToast}
      />
    </div>
  );
}
