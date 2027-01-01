/**
 * @file 组织所选仓库的文件变动、历史、工作树和文件标签。
 * @implementation 锁定时要求精确工作树匹配并支持重选，切入文件标签后停用隐藏视图的审查。
 * @updated 2027-01-02T00:58:00+08:00
 */
import './git.css';
import { useEffect, useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Files, GitBranch, Layers, Plus } from 'lucide-react';
import { useGitFiles } from '@/use-query/git/use-git-files';
import { Button } from '@components/ui/button';
import { usePanelActionHandlers } from '@/app/quick-actions/panel-action-runtime';
import { useUiTranslation } from '@/i18n';
import { useGitOverview } from '@/use-query/git/use-git-overview';
import { useGitRepoStatus } from '@/use-query/git/use-git-repo-status';
import { useGitWorkspaceSync } from '@/use-query/git/use-git-workspace-sync';
import { ApiError } from '@/api/client';
import { GitFilesView, GitQueryFeedback } from './views';
import { GitHistoryView } from './history/history-view';
import { GitWorktreesView } from './worktrees';
import { GitStateBanner } from './state-banner';
import { useGitToast } from './hooks/use-git-toast';
import { GitFileReader, type GitReaderScroll } from './files/reader';
import type { QuoteGitCode } from './code-selection';
import { gitOpenFileKey, type GitOpenFile } from './open-file';
import {
  GitBoardActionsToolbar,
  GitBoardCreateDialog,
  GitBoardFileTabs,
  GitBoardOpenFilesMenu,
  GitBoardUnavailableTree,
  type OpenFileTab,
} from './board/board-chrome';
import { AppTooltip } from '@components/ui/tooltip';

const tabs = ['files', 'history', 'worktrees'] as const;
const tabIcons = { files: Files, history: GitBranch, worktrees: Layers };
type GitTab = (typeof tabs)[number];

export function GitBoard({
  toolbarHost,
  projectId,
  initialTree,
  lockTree = false,
  onTreeSelection,
  initialTab,
  tabRequestSeq,
  fileRequest,
  commitRequest,
  busy,
  onBusy,
  onCreated,
  onQuoteCode,
  chooseRepository,
}: {
  toolbarHost: HTMLDivElement | null;
  projectId: string;
  initialTree?: string;
  lockTree?: boolean;
  onTreeSelection?: (tree: string) => void;
  initialTab?: GitTab;
  tabRequestSeq?: number;
  fileRequest?: {
    readonly path: string;
    readonly ref?: string;
    readonly line?: number;
    readonly column?: number;
    readonly seq: number;
  };
  commitRequest?: {
    readonly oid: string;
    readonly seq: number;
  };
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onCreated: (id: string) => void;
  onQuoteCode?: QuoteGitCode;
  chooseRepository: () => void;
}) {
  const { t, locale } = useUiTranslation('git');
  const { overview, refresh } = useGitOverview(projectId);
  const [tab, setTab] = useState<GitTab>(initialTab ?? 'files');
  const [selectedTree, setSelectedTree] = useState(initialTree ?? projectId);
  const selectTree = (treeId: string) => {
    setSelectedTree(treeId);
    onTreeSelection?.(treeId);
  };
  const data = overview.data;
  const exactTree = data?.worktrees.find(({ id }) => id === selectedTree);
  const tree =
    exactTree ?? (lockTree ? undefined : data?.worktrees.find(({ id }) => id === projectId));
  const unavailableTarget =
    lockTree &&
    (overview.isError || !tree || tree.scope === 'external' || (!busy && tree.state !== 'ready'));
  const [creating, setCreating] = useState(false);
  const [fileTabs, setFileTabs] = useState<{ items: OpenFileTab[]; active?: string }>({
    items: [],
  });
  const baseId = useId();
  const createTrigger = useRef<HTMLButtonElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const fileStrip = useRef<HTMLDivElement>(null);
  const focusSelectedTab = useRef(false);
  const lastHandledFileSeq = useRef(0);
  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
      // Preserve file tab activation when a new fileRequest accompanies this tab switch.
      if (!fileRequest || fileRequest.seq <= lastHandledFileSeq.current) {
        setFileTabs((current) => (current.active ? { ...current, active: undefined } : current));
      }
    }
  }, [fileRequest, initialTab, tabRequestSeq]);
  const lastHandledCommitSeq = useRef(0);
  const readerScroll = useRef(new Map<string, GitReaderScroll>());
  const fileTabId = (key: string) => baseId + '-file-' + encodeURIComponent(key);
  const selectedTabId = fileTabs.active ? fileTabId(fileTabs.active) : baseId + '-' + tab;
  const fileVersion = ({ target }: GitOpenFile) => {
    const source = t(`diff.source.${target.source}`);
    return target.kind === 'history' ? source + ' ' + target.commitOid.slice(0, 8) : source;
  };
  const selectFile = (key: string) => setFileTabs((current) => ({ ...current, active: key }));

  const openFile = useCallback((file: GitOpenFile) => {
    const key = gitOpenFileKey(file);
    focusSelectedTab.current = true;
    setFileTabs((current) => ({
      items: current.items.some((item) => item.key === key)
        ? current.items.map((item) =>
            item.key === key &&
            (file.initialLine !== undefined ||
              file.initialColumn !== undefined ||
              file.initialLineSeq !== undefined)
              ? {
                  ...item,
                  initialLine: file.initialLine,
                  initialColumn: file.initialColumn,
                  initialLineSeq: file.initialLineSeq,
                }
              : item,
          )
        : [...current.items, { ...file, key }],
      active: key,
    }));
  }, []);
  useEffect(() => {
    if (!fileRequest || fileRequest.seq <= lastHandledFileSeq.current) return;
    if (lockTree && !data && !overview.isError) return;
    lastHandledFileSeq.current = fileRequest.seq;
    if (unavailableTarget) return;
    openFile({
      worktreeId: selectedTree,
      initialLine: fileRequest.line,
      initialColumn: fileRequest.column,
      initialLineSeq: fileRequest.seq,
      target: fileRequest.ref
        ? {
            kind: 'history',
            commitOid: fileRequest.ref,
            source: 'commit',
            path: fileRequest.path,
          }
        : {
            kind: 'worktree',
            worktreeId: selectedTree,
            source: 'worktree',
            path: fileRequest.path,
          },
    });
  }, [data, fileRequest, lockTree, openFile, overview.isError, selectedTree, unavailableTarget]);
  useEffect(() => {
    if (!commitRequest || commitRequest.seq <= lastHandledCommitSeq.current) return;
    lastHandledCommitSeq.current = commitRequest.seq;
    setTab('history');
    setFileTabs((current) => (current.active ? { ...current, active: undefined } : current));
  }, [commitRequest]);
  const closeFile = (key: string) => {
    readerScroll.current.delete(key);
    focusSelectedTab.current = true;
    setFileTabs((current) => {
      const index = current.items.findIndex((item) => item.key === key);
      if (index === -1) return current;
      const items = current.items.filter((item) => item.key !== key);
      const replacement = items[index] ?? items[index - 1];
      return { items, active: current.active === key ? replacement?.key : current.active };
    });
  };
  const selectView = (view: GitTab) => {
    setTab(view);
    setFileTabs((current) => (current.active ? { ...current, active: undefined } : current));
  };

  useLayoutEffect(() => {
    if (!focusSelectedTab.current) return;
    focusSelectedTab.current = false;
    document.getElementById(selectedTabId)?.focus();
  }, [selectedTabId, fileTabs.items.length]);

  useLayoutEffect(() => {
    if (!fileTabs.active) return;
    const strip = fileStrip.current;
    const item = document.getElementById(selectedTabId)?.parentElement;
    if (!strip || !item) return;
    const reveal = () => {
      const bounds = strip.getBoundingClientRect();
      const tabBounds = item.getBoundingClientRect();
      if (tabBounds.left < bounds.left) strip.scrollLeft += tabBounds.left - bounds.left;
      else if (tabBounds.right > bounds.right) strip.scrollLeft += tabBounds.right - bounds.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(item);
    return () => observer.disconnect();
  }, [fileTabs.active, selectedTabId, locale]);

  const fileStatus = useGitFiles(
    projectId,
    !unavailableTarget && tree?.state === 'ready' && tree.scope !== 'external'
      ? tree.id
      : undefined,
  );
  const changedFiles = fileStatus.data?.files.length;
  const repoStatus = useGitRepoStatus(projectId, unavailableTarget ? undefined : tree?.path);
  const { showToast } = useGitToast();
  const visibleFile = fileTabs.items.find(({ key }) => key === fileTabs.active);
  const observedTree =
    visibleFile?.target.kind === 'worktree'
      ? data?.worktrees.find(({ id }) => id === visibleFile.worktreeId)
      : tree;
  useGitWorkspaceSync(
    projectId,
    !unavailableTarget && observedTree?.scope !== 'external' && observedTree?.state === 'ready'
      ? observedTree.id
      : undefined,
  );

  const handleRefreshAll = useCallback(() => {
    void refresh();
  }, [refresh]);

  const [latestCommitRequest, setLatestCommitRequest] = useState<{
    readonly oid: string;
    readonly seq: number;
  }>();
  const [latestCommitSeq, setLatestCommitSeq] = useState(0);
  const handleShowLatestCommit = useCallback(() => {
    selectView('history');
    setLatestCommitSeq((current) => current + 1);
  }, []);
  useEffect(() => {
    if (!latestCommitSeq) return;
    const head = tree?.head;
    if (!head) return;
    setLatestCommitRequest({ oid: head, seq: latestCommitSeq });
  }, [latestCommitSeq, tree?.head]);

  const isNotRepository =
    overview.data?.isRepository === false ||
    (overview.error instanceof ApiError && overview.error.code === 'GIT_NOT_REPOSITORY');
  const notifyNotRepository = useCallback(() => {
    showToast(t('workspace.notRepository'), 'error');
  }, [showToast, t]);

  const { run: runBoardAction } = usePanelActionHandlers('atelier.git', {
    projectId,
    ready: !busy,
    handlers: isNotRepository
      ? {
          refresh: handleRefreshAll,
          pull: notifyNotRepository,
          push: notifyNotRepository,
          'ai-commit': notifyNotRepository,
          'latest-commit': notifyNotRepository,
          'ask-commit': notifyNotRepository,
        }
      : unavailableTarget
        ? { refresh: handleRefreshAll }
        : {
            refresh: handleRefreshAll,
            'latest-commit': handleShowLatestCommit,
          },
  });

  if (isNotRepository) {
    return (
      <div className="git-feedback" role="alert">
        <p>{t('workspace.notRepository')}</p>
        <Button size="sm" variant="outline" onClick={chooseRepository}>
          {t('workspace.choose')}
        </Button>
      </div>
    );
  }

  if (unavailableTarget) {
    if (overview.error || !data) {
      return <GitQueryFeedback error={overview.error} retry={() => void overview.refetch()} />;
    }
    return <GitBoardUnavailableTree trees={data.worktrees} selectTree={selectTree} busy={busy} />;
  }

  return (
    <>
      <div className="git-board-controls" data-open-files={fileTabs.items.length > 0 || undefined}>
        <div
          className="git-workbench-tabs"
          role="tablist"
          aria-label={t('board.views')}
          ref={tabList}
          onKeyDown={(event) => {
            if (
              busy ||
              !(event.target instanceof HTMLButtonElement) ||
              event.target.getAttribute('role') !== 'tab'
            )
              return;
            const elements = Array.from(
              tabList.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
            );
            const index = elements.indexOf(event.target);
            const positions: Record<string, number> = {
              ArrowLeft: (index - 1 + elements.length) % elements.length,
              ArrowRight: (index + 1) % elements.length,
              Home: 0,
              End: elements.length - 1,
            };
            const next = elements[positions[event.key] ?? -1];
            if (!next) return;
            event.preventDefault();
            next.click();
            next.focus();
          }}
        >
          <div className="git-tablist" role="presentation">
            {tabs.map((view) => {
              const Icon = tabIcons[view];
              const label = t(`board.${view}`);
              const selected = !fileTabs.active && view === tab;
              return (
                <AppTooltip key={view} content={label} side="top">
                  <Button
                    role="tab"
                    size="sm"
                    variant="ghost"
                    id={baseId + '-' + view}
                    aria-controls={baseId + '-panel'}
                    aria-label={label}
                    className={
                      selected
                        ? 'rounded-none px-2 font-semibold text-primary'
                        : 'rounded-none px-2 text-muted-foreground'
                    }
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    disabled={busy}
                    onClick={() => selectView(view)}
                  >
                    <Icon
                      data-icon="inline-start"
                      className="git-workbench-tab-icon"
                      aria-hidden="true"
                    />
                    <span className="git-workbench-tab-label">{label}</span>
                    {view === 'files' && changedFiles ? (
                      <span className="git-workbench-tab-count">{changedFiles}</span>
                    ) : null}
                  </Button>
                </AppTooltip>
              );
            })}
          </div>
          <GitBoardFileTabs
            items={fileTabs.items}
            active={fileTabs.active}
            busy={busy}
            fileStrip={fileStrip}
            fileTabId={fileTabId}
            fileVersion={fileVersion}
            selectFile={selectFile}
            closeFile={closeFile}
          />
        </div>
        <GitBoardOpenFilesMenu
          items={fileTabs.items}
          active={fileTabs.active}
          busy={busy}
          fileTabId={fileTabId}
          fileVersion={fileVersion}
          selectFile={selectFile}
        />
        {toolbarHost &&
          createPortal(
            <GitBoardActionsToolbar
              projectId={projectId}
              data={data}
              tree={tree}
              tab={tab}
              repoStatus={repoStatus}
              busy={busy}
              isFetching={overview.isFetching}
              selectTree={selectTree}
              onRefreshAll={handleRefreshAll}
              onTriggerRefresh={() => runBoardAction('refresh')}
              showToast={showToast}
            />,
            toolbarHost,
          )}
        {!fileTabs.active && (
          <AppTooltip content={t('create.title')}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="git-board-create px-2"
              aria-label={t('create.title')}
              ref={createTrigger}
              disabled={!data || Boolean(overview.error) || busy}
              onClick={() => setCreating(true)}
            >
              <Plus data-icon="inline-start" aria-hidden="true" />
              <span>{t('create.title')}</span>
            </Button>
          </AppTooltip>
        )}
      </div>
      {!fileTabs.active && (
        <GitStateBanner
          cwd={tree?.path}
          status={repoStatus}
          onViewConflicts={() => setTab('files')}
          onRefreshAll={handleRefreshAll}
          showToast={showToast}
          onCreateBranch={() => setCreating(true)}
        />
      )}
      <div
        className="git-panel"
        role="tabpanel"
        id={baseId + '-panel'}
        aria-labelledby={baseId + '-' + tab}
        hidden={Boolean(fileTabs.active)}
      >
        {!data || overview.error || !tree ? (
          <GitQueryFeedback error={overview.error} retry={() => void overview.refetch()} />
        ) : tab === 'worktrees' ? (
          <GitWorktreesView
            projectId={projectId}
            tree={tree}
            trees={data.worktrees}
            onSelect={selectTree}
            onFiles={() => setTab('files')}
            onBusy={onBusy}
          />
        ) : tab === 'files' ? (
          <GitFilesView
            visible={!fileTabs.active}
            onOpenFile={openFile}
            key={tree.id}
            projectId={projectId}
            tree={tree}
            busy={busy}
            onBusy={onBusy}
            repoStatus={repoStatus}
            onRefreshAll={handleRefreshAll}
            showToast={showToast}
          />
        ) : (
          <GitHistoryView
            onQuoteCode={onQuoteCode}
            onOpenFile={openFile}
            key={tree.id}
            projectId={projectId}
            overview={data}
            commitRequest={commitRequest}
            latestCommitRequest={latestCommitRequest}
            onBusy={onBusy}
            tree={tree}
            repoStatus={repoStatus}
            onRefreshAll={handleRefreshAll}
            showToast={showToast}
            onJumpToWorktree={(worktreeId, preferredTab) => {
              selectTree(worktreeId);
              selectView(preferredTab);
            }}
            onWorktreeRemoved={(removedId) => {
              if (selectedTree === removedId && !lockTree) selectTree(projectId);
              setFileTabs((current) => {
                const removedKeys = new Set(
                  current.items
                    .filter(
                      (item) => item.target.kind === 'worktree' && item.worktreeId === removedId,
                    )
                    .map((item) => item.key),
                );
                if (removedKeys.size === 0) return current;
                for (const key of removedKeys) readerScroll.current.delete(key);
                const items = current.items.filter((item) => !removedKeys.has(item.key));
                const active =
                  current.active && removedKeys.has(current.active) ? undefined : current.active;
                return { items, active };
              });
            }}
          />
        )}
      </div>
      {fileTabs.items.map((file) => {
        const id = fileTabId(file.key);
        const active = fileTabs.active === file.key;
        return (
          <div
            className="git-panel git-reader-panel"
            role="tabpanel"
            key={file.key}
            id={id + '-panel'}
            aria-labelledby={id}
            hidden={!active}
          >
            {active && (
              <GitFileReader
                projectId={projectId}
                file={file}
                showToast={showToast}
                onQuoteCode={onQuoteCode}
                checkout={
                  data?.worktrees.find(({ id }) => id === file.worktreeId)?.branch ?? undefined
                }
                position={readerScroll.current.get(file.key)}
                onScroll={(position) => readerScroll.current.set(file.key, position)}
              />
            )}
          </div>
        );
      })}
      <GitBoardCreateDialog
        open={creating}
        busy={busy}
        projectId={projectId}
        data={data}
        tree={tree}
        createTrigger={createTrigger}
        onClose={() => setCreating(false)}
        onCreated={onCreated}
        onBusy={onBusy}
      />
    </>
  );
}
