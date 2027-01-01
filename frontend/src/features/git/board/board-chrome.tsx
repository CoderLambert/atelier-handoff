/**
 * @file 提供 GitBoard 顶部文件标签栏、操作工具条与新建开发会话对话框。
 * @implementation 复用工作树选择器支持正常工具栏和目标失效后的重选，保留文件标签和创建会话的焦点恢复。
 * @updated 2027-01-01T16:50:00+08:00
 */
import { useState, type RefObject } from 'react';
import { Check, ChevronDown, FileCode2, GitBranch, RefreshCw, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import { useGitPrStatus } from '@/use-query/git/use-git-pr-status';
import type { GitOverview, GitWorktree } from '@shared/git/git-workbench';
import type { GitRepoStatus } from '@shared/desktop/git';
import { CreateDevelopmentSession } from '../create-development-session';
import { GitBranchName } from '../history/branch-name';
import { GitSyncButton } from '../sync-button';
import { CreatePrDialog } from '../widgets/create-pr-dialog';
import { PrStatusPill } from '../widgets/pr-status-pill';
import type { GitOpenFile } from '../open-file';
import { AppTooltip } from '@components/ui/tooltip';

export type OpenFileTab = GitOpenFile & { key: string };

export function GitBoardFileTabs({
  items,
  active,
  busy,
  fileStrip,
  fileTabId,
  fileVersion,
  selectFile,
  closeFile,
}: {
  items: readonly OpenFileTab[];
  active?: string;
  busy: boolean;
  fileStrip: RefObject<HTMLDivElement | null>;
  fileTabId: (key: string) => string;
  fileVersion: (file: OpenFileTab) => string;
  selectFile: (key: string) => void;
  closeFile: (key: string) => void;
}) {
  const { t } = useUiTranslation('git');
  if (items.length === 0) return null;

  return (
    <div className="git-reader-tabs" role="presentation" ref={fileStrip}>
      {items.map((file) => {
        const id = fileTabId(file.key);
        const version = fileVersion(file);
        const label = t('diff.fileTab', { path: file.target.path, version });
        const selected = active === file.key;
        return (
          <div
            className="git-reader-tab"
            role="presentation"
            key={file.key}
            data-selected={selected || undefined}
          >
            <AppTooltip content={label} side="top">
              <Button
                role="tab"
                type="button"
                variant="ghost"
                size="sm"
                id={id}
                aria-controls={id + '-panel'}
                aria-label={label}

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
                <span className="git-reader-tab-name">{file.target.path.split('/').at(-1)}</span>
                <small className="git-reader-tab-version">{version}</small>
              </Button>
            </AppTooltip>
            <AppTooltip
              content={t('diff.closeFileTab', { path: file.target.path, version })}
              side="top"
            >
              <Button
                type="button"
                className="git-reader-tab-close"
                variant="ghost"
                size="icon-xs"
                tabIndex={-1}
                aria-label={t('diff.closeFileTab', { path: file.target.path, version })}

                disabled={busy}
                onClick={() => closeFile(file.key)}
              >
                <X aria-hidden="true" />
              </Button>
            </AppTooltip>
          </div>
        );
      })}
    </div>
  );
}

export function GitBoardOpenFilesMenu({
  items,
  active,
  busy,
  fileTabId,
  fileVersion,
  selectFile,
}: {
  items: readonly OpenFileTab[];
  active?: string;
  busy: boolean;
  fileTabId: (key: string) => string;
  fileVersion: (file: OpenFileTab) => string;
  selectFile: (key: string) => void;
}) {
  const { t } = useUiTranslation('git');
  if (items.length <= 1) return null;

  return (
    <DropdownMenu>
      <AppTooltip content={t('diff.openFiles')} side="top">
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="git-reader-tab-menu"
            aria-label={t('diff.openFiles')}

            disabled={busy}
          >
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </AppTooltip>
      <DropdownMenuContent className="max-h-[min(50vh,360px)] max-w-[min(80vw,540px)] overflow-auto">
        {items.map((file) => (
          <DropdownMenuItem
            key={file.key}
            onSelect={() => {
              selectFile(file.key);
              requestAnimationFrame(() => document.getElementById(fileTabId(file.key))?.focus());
            }}
          >
            <FileCode2 size={14} aria-hidden="true" />
            <AppTooltip content={file.target.path} side="top">
              <span className="min-w-0 truncate">{file.target.path}</span>
            </AppTooltip>
            <span className="shrink-0 text-muted-foreground">{fileVersion(file)}</span>
            {active === file.key ? <Check size={14} aria-hidden="true" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function GitBoardTreeSelect({
  tree,
  trees,
  selectTree,
  busy,
}: {
  tree?: GitWorktree;
  trees: readonly GitWorktree[];
  selectTree: (id: string) => void;
  busy: boolean;
}) {
  const { t } = useUiTranslation('git');
  const branchName = tree?.branch ?? t('worktree.detached');
  return (
    <Select disabled={busy} value={tree?.id ?? ''} onValueChange={selectTree}>
      <AppTooltip
        content={tree ? t('worktree.currentBranch', { branch: branchName }) : t('worktree.select')}
      >
        <SelectTrigger
          className="git-tree-select min-w-0 border-transparent bg-transparent px-1 text-muted-foreground"
          size="sm"
          aria-label={t('worktree.select')}
        >
          <GitBranch aria-hidden="true" />
          {tree ? (
            <SelectValue>
              <GitBranchName name={branchName} />
            </SelectValue>
          ) : (
            <SelectValue placeholder={t('worktree.select')} />
          )}
        </SelectTrigger>
      </AppTooltip>
      <SelectContent position="popper" className="max-w-[min(80vw,540px)]">
        {trees
          .filter((item) => item.scope !== 'external')
          .map((item) => (
            <SelectItem value={item.id} key={item.id}>
              {item.scope === 'project' ? t('scope.project') + ' · ' : ''}
              {item.branch ?? t('worktree.detached')}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

export function GitBoardUnavailableTree({
  trees,
  selectTree,
  busy,
}: {
  trees: readonly GitWorktree[];
  selectTree: (id: string) => void;
  busy: boolean;
}) {
  const { t } = useUiTranslation('git');
  return (
    <div className="git-feedback" role="alert">
      <p>{t('worktree.notReady')}</p>
      <GitBoardTreeSelect
        trees={trees.filter((item) => item.state === 'ready')}
        selectTree={selectTree}
        busy={busy}
      />
    </div>
  );
}

export function GitBoardActionsToolbar({
  projectId,
  data,
  tree,
  tab,
  repoStatus,
  busy,
  isFetching,
  selectTree,
  onRefreshAll,
  onTriggerRefresh,
  showToast,
}: {
  projectId: string;
  data?: GitOverview;
  tree?: GitWorktree;
  tab: 'files' | 'history' | 'worktrees';
  repoStatus?: GitRepoStatus | null;
  busy: boolean;
  isFetching: boolean;
  selectTree: (id: string) => void;
  onRefreshAll: () => void;
  onTriggerRefresh: () => void;
  showToast: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}) {
  const { t } = useUiTranslation('git');
  const [createPrOpen, setCreatePrOpen] = useState(false);
  const prStatusQuery = useGitPrStatus(
    projectId,
    tree?.id ?? '',
    tree?.branch,
    Boolean(tree && tab !== 'worktrees'),
  );

  const branchName = tree?.branch ?? t('worktree.detached');
  return (
    <div className="git-board-toolbar">
      {data && tree && tab !== 'worktrees' ? (
        <GitBoardTreeSelect
          tree={tree}
          trees={data.worktrees}
          selectTree={selectTree}
          busy={busy}
        />
      ) : tree ? (
        <AppTooltip content={t('worktree.currentBranch', { branch: branchName })}>
          <span className="git-tree-select flex items-center gap-2 text-sm text-muted-foreground">
            <GitBranch size={16} className="shrink-0" aria-hidden="true" />
            <GitBranchName name={branchName} />
          </span>
        </AppTooltip>
      ) : null}
      <div className="git-board-actions">
        {tree && tab !== 'worktrees' && (
          <PrStatusPill
            className="git-board-pr"
            data={prStatusQuery.data}
            onCreatePr={() => setCreatePrOpen(true)}
          />
        )}
        <GitSyncButton
          projectId={projectId}
          cwd={tree?.path}
          status={repoStatus ?? null}
          onRefreshAll={onRefreshAll}
          showToast={showToast}
        />
        <AppTooltip content={t('board.refresh')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={busy || isFetching}
            aria-label={t('board.refresh')}

            onClick={onTriggerRefresh}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
      {tree && (
        <CreatePrDialog
          open={createPrOpen}
          onOpenChange={setCreatePrOpen}
          projectId={projectId}
          worktreeId={tree.id}
          branches={data?.branches ?? []}
          currentBranch={tree.branch}
        />
      )}
    </div>
  );
}

export function GitBoardCreateDialog({
  open,
  busy,
  projectId,
  data,
  tree,
  createTrigger,
  onClose,
  onCreated,
  onBusy,
}: {
  open: boolean;
  busy: boolean;
  projectId: string;
  data?: GitOverview;
  tree?: GitWorktree;
  createTrigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onCreated: (id: string) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useUiTranslation('git');

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !busy) onClose();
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
          onBack={onClose}
          onCreated={onCreated}
          onBusy={onBusy}
        />
      </DialogContent>
    </Dialog>
  );
}
