/**
 * @file 组织所选仓库的文件变动、历史、工作树和文件标签。
 * @implementation 管理工作树、视图、文件标签和滚动位置，支持同仓按序号无损切换子视图，协调同步反馈并接入忙碌保护。
 * @updated 2026-12-24T18:30:00+08:00
 */
import './git.css';
import { useEffect, useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  FileCode2,
  FolderGit2,
  GitBranch,
  GitCompareArrows,
  History,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { usePanelActionHandlers } from '@/app/quick-actions/panel-action-runtime';
import { useUiTranslation } from '@/i18n';
import { useGitOverview } from '@/use-query/git/use-git-overview';
import { useGitRepoStatus } from '@/use-query/git/use-git-repo-status';
import { useGitWorkspaceSync } from '@/use-query/git/use-git-workspace-sync';
import { ApiError } from '@/api/client';
import { CreateDevelopmentSession } from './create-development-session';
import { GitFilesView, GitQueryFeedback } from './views';
import { GitHistoryView } from './history/history-view';
import { GitWorktreesView } from './worktrees';
import { GitSyncButton } from './sync-button';
import { GitStateBanner } from './state-banner';
import { useGitToast } from './hooks/use-git-toast';
import { GitFileReader, type GitReaderScroll } from './files/reader';
import type { QuoteGitCode } from './code-selection';
import { gitOpenFileKey, type GitOpenFile } from './open-file';

const tabs = ['files', 'history', 'worktrees'] as const;
const tabIcons = { files: GitCompareArrows, history: History, worktrees: FolderGit2 };
type GitTab = (typeof tabs)[number];
type OpenFileTab = GitOpenFile & { key: string };

export function GitBoard({
  projectId,
  initialTree,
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
  projectId: string;
  initialTree?: string;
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
  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
      // Preserve file tab activation when a new fileRequest accompanies this tab switch.
      if (!fileRequest || fileRequest.seq <= lastHandledFileSeq.current) {
        setFileTabs((current) => (current.active ? { ...current, active: undefined } : current));
      }
    }
  }, [fileRequest, initialTab, tabRequestSeq]);
  const [selectedTree, selectTree] = useState(initialTree ?? projectId);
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
    lastHandledFileSeq.current = fileRequest.seq;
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
  }, [fileRequest, openFile, selectedTree]);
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

  const data = overview.data;
  const tree =
    data?.worktrees.find(({ id }) => id === selectedTree) ??
    data?.worktrees.find(({ id }) => id === projectId);

  const repoStatus = useGitRepoStatus(projectId, tree?.path);
  const { showToast, ToastRenderer } = useGitToast();
  const visibleFile = fileTabs.items.find(({ key }) => key === fileTabs.active);
  const observedTree =
    visibleFile?.target.kind === 'worktree'
      ? data?.worktrees.find(({ id }) => id === visibleFile.worktreeId)
      : tree;
  useGitWorkspaceSync(
    projectId,
    observedTree?.scope !== 'external' && observedTree?.state === 'ready'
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
        }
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
              return (
                <Button
                  key={view}
                  role="tab"
                  size="sm"
                  variant="ghost"
                  id={baseId + '-' + view}
                  aria-controls={baseId + '-panel'}
                  aria-label={label}
                  title={label}
                  aria-selected={!fileTabs.active && view === tab}
                  tabIndex={!fileTabs.active && view === tab ? 0 : -1}
                  disabled={busy}
                  onClick={() => selectView(view)}
                >
                  <Icon className="git-workbench-tab-icon" aria-hidden="true" />
                  <span className="git-workbench-tab-label">{label}</span>
                </Button>
              );
            })}
          </div>
          {fileTabs.items.length > 0 ? (
            <div className="git-reader-tabs" role="presentation" ref={fileStrip}>
              {fileTabs.items.map((file) => {
                const id = fileTabId(file.key);
                const version = fileVersion(file);
                const label = t('diff.fileTab', { path: file.target.path, version });
                const selected = fileTabs.active === file.key;
                return (
                  <div
                    className="git-reader-tab"
                    role="presentation"
                    key={file.key}
                    data-selected={selected || undefined}
                  >
                    <Button
                      role="tab"
                      type="button"
                      variant="ghost"
                      size="sm"
                      id={id}
                      aria-controls={id + '-panel'}
                      aria-label={label}
                      title={label}
                      aria-selected={selected}
                      aria-keyshortcuts="Delete"
                      tabIndex={selected ? 0 : -1}
                      disabled={busy}
                      onClick={() => selectFile(file.key)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Delete') return;
                        event.preventDefault();
                        closeFile(file.key);
                      }}
                    >
                      <FileCode2 aria-hidden="true" />
                      <span className="git-reader-tab-name">
                        {file.target.path.split('/').at(-1)}
                      </span>
                      <small className="git-reader-tab-version">{version}</small>
                    </Button>
                    <Button
                      type="button"
                      className="git-reader-tab-close"
                      variant="ghost"
                      size="icon-xs"
                      tabIndex={-1}
                      aria-label={t('diff.closeFileTab', { path: file.target.path, version })}
                      title={t('diff.closeFileTab', { path: file.target.path, version })}
                      disabled={busy}
                      onClick={() => closeFile(file.key)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
        {fileTabs.items.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="git-reader-tab-menu"
                aria-label={t('diff.openFiles')}
                title={t('diff.openFiles')}
                disabled={busy}
              >
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-[min(50vh,360px)] max-w-[min(80vw,540px)] overflow-auto">
              {fileTabs.items.map((file) => (
                <DropdownMenuItem
                  key={file.key}
                  onSelect={() => {
                    selectFile(file.key);
                    requestAnimationFrame(() =>
                      document.getElementById(fileTabId(file.key))?.focus(),
                    );
                  }}
                >
                  <FileCode2 size={14} aria-hidden="true" />
                  <span className="min-w-0 truncate" title={file.target.path}>
                    {file.target.path}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{fileVersion(file)}</span>
                  {fileTabs.active === file.key ? <Check size={14} aria-hidden="true" /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {!fileTabs.active && (
          <div className="git-board-actions">
            {data && tree && tab !== 'worktrees' ? (
              <Select value={tree.id} onValueChange={selectTree}>
                <SelectTrigger
                  className="git-tree-select"
                  size="sm"
                  aria-label={t('worktree.select')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {data.worktrees
                    .filter((item) => item.scope !== 'external')
                    .map((item) => (
                      <SelectItem value={item.id} key={item.id}>
                        {item.scope === 'project'
                          ? t('scope.project')
                          : (item.branch ?? t('worktree.detached'))}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            ) : null}
            <GitSyncButton
              projectId={projectId}
              cwd={tree?.path}
              status={repoStatus}
              onRefreshAll={handleRefreshAll}
              showToast={showToast}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={busy || overview.isFetching}
              aria-label={t('board.refresh')}
              title={t('board.refresh')}
              onClick={() => runBoardAction('refresh')}
            >
              <RefreshCw aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              ref={createTrigger}
              disabled={!data || Boolean(overview.error) || busy}
              onClick={() => setCreating(true)}
            >
              <Plus data-icon="inline-start" aria-hidden="true" />
              {t('create.title')}
            </Button>
          </div>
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
              if (selectedTree === removedId) selectTree(projectId);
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
      <Dialog
        open={creating}
        onOpenChange={(open) => {
          if (!open && !busy) setCreating(false);
        }}
      >
        <DialogContent
          className="git-create-dialog"
          showCloseButton={!busy}
          onCloseAutoFocus={(event) => {
            if (!createTrigger.current?.isConnected) return;
            event.preventDefault();
            createTrigger.current.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="git-board-title">
              <GitBranch aria-hidden="true" />
              {t('create.title')}
            </DialogTitle>
            <DialogDescription>{t('create.description')}</DialogDescription>
          </DialogHeader>
          <CreateDevelopmentSession
            projectId={projectId}
            branches={data?.branches ?? []}
            sourceWorktreeId={
              tree?.scope === 'managed' && tree.state === 'ready' ? tree.id : undefined
            }
            onBack={() => setCreating(false)}
            onCreated={onCreated}
            onBusy={onBusy}
          />
        </DialogContent>
      </Dialog>
      <ToastRenderer />
    </>
  );
}
