/**
 * @file 展示 Git 文件、提交、差异及操作入口。
 * @implementation 编排工作树查询、提交与丢弃流程，仅在文件变动视图可见时允许预览审查。
 * @updated 2026-12-31T22:57:00+08:00
 */
import { useRef, useState } from 'react';
import { ChevronDown, GitCommitHorizontal, LoaderCircle, Sparkles, Trash2, X } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { translateError, useUiTranslation } from '@/i18n';
import { useAbandonMultiCommit } from '@/use-query/git/use-abandon-multi-commit';
import { useDiscardGitFiles } from '@/use-query/git/use-discard-git-files';
import { useGitFiles } from '@/use-query/git/use-git-files';
import { usePendingMultiCommits } from '@/use-query/git/use-pending-multi-commits';
import { useRecoverMultiCommit } from '@/use-query/git/use-recover-multi-commit';
import { useUpdateGitFileIndex } from '@/use-query/git/use-update-git-file-index';
import type { GitRepoStatus } from '@shared/desktop/git';
import type { GitDiffLayer, GitFileDiscardRequest, GitWorktree } from '@shared/git/git-workbench';

import { GitFileDetailPane, GitQueryFeedback } from './files/detail-pane';
import { GitDiscardConfirmDialog } from './files/discard-dialog';
import { GitFileListPane } from './files/list-pane';
import {
  GIT_DIFF_LAYERS,
  collectAllDiscardTargets,
  layerFiles,
  resolveFullFileSource,
} from './files/view-helpers';
import { useGitMultiCommitReview } from './hooks/use-git-multi-commit-review';
import { useGitQuickCommit } from './hooks/use-git-quick-commit';
import { GitMultiCommitDialog } from './multi-commit/dialog';
import type { GitOpenFile } from './open-file';
import { GitQuickCommitDialog } from './quick-commit-dialog';
import { AppTooltip } from '@components/ui/tooltip';

export { GitQueryFeedback } from './files/detail-pane';

export function GitFilesView({
  visible = true,
  projectId,
  tree,
  onOpenFile,
  busy,
  onBusy,
  repoStatus,
  onRefreshAll,
  showToast,
}: {
  visible?: boolean;
  projectId: string;
  tree: GitWorktree;
  onOpenFile: (file: GitOpenFile) => void;
  busy: boolean;
  onBusy: (value: boolean) => void;
  repoStatus?: GitRepoStatus | null;
  onRefreshAll?: () => void;
  showToast?: (msg: string, type?: 'success' | 'error', stderr?: string) => void;
}) {
  const { t } = useUiTranslation('git');
  const [selected, choose] = useState<{ path: string; layer: GitDiffLayer }>();
  const [comparisonPath, setComparisonPath] = useState<string>();
  const [split, setSplit] = useState(false);
  const [discardTargets, setDiscardTargets] = useState<GitFileDiscardRequest['targets']>();

  const toolbar = useRef<HTMLDivElement>(null);
  const fileList = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const discardTrigger = useRef<HTMLButtonElement>(null);
  const available = tree.state === 'ready' && tree.scope !== 'external';
  const status = useGitFiles(projectId, available ? tree.id : undefined);
  const fileIndex = useUpdateGitFileIndex(projectId, tree.id);
  const discard = useDiscardGitFiles(projectId, tree.id);
  const pending = usePendingMultiCommits(projectId, tree.id, available);
  const recovery = useRecoverMultiCommit(projectId, tree.id);
  const abandonment = useAbandonMultiCommit(projectId, tree.id);
  const review = useGitMultiCommitReview(projectId, tree.id, onBusy);

  const groups = GIT_DIFF_LAYERS.map((layer) => ({
    layer,
    files: status.data?.files.filter((file) => layerFiles(file, layer)) ?? [],
  }));
  const conflictFiles = repoStatus?.conflictFiles ?? [];
  const quickCommit = useGitQuickCommit({
    projectId,
    treeId: tree.id,
    worktreeReady: available,
    statusReady: available && Boolean(status.data) && !status.isError && !pending.isPending,
    statusFailed: Boolean(status.error || pending.isError),
    conflictCount: conflictFiles.length,
    hasPendingMultiCommit: Boolean(pending.data?.items.length),
    stagedCount: groups[0]?.files.length ?? 0,
    totalCount: status.data?.files.length ?? 0,
    onBusy,
    onCommitted: () => {
      void status.refetch();
      onRefreshAll?.();
    },
    showToast,
  });
  const quickCommitBusy = quickCommit.phase !== 'idle';
  const firstGroup = groups.find(({ files }) => files.length);
  const firstFile = firstGroup?.files[0];
  const selectedGroup =
    selected &&
    (groups.find(
      ({ layer, files }) =>
        layer === selected.layer && files.some(({ path }) => path === selected.path),
    ) ??
      groups.find(({ files }) => files.some(({ path }) => path === selected.path)));
  const current =
    selectedGroup && selected
      ? { path: selected.path, layer: selectedGroup.layer }
      : firstGroup && firstFile
        ? { path: firstFile.path, layer: firstGroup.layer }
        : undefined;
  const hasBothLayers = Boolean(
    current &&
    status.data?.files.some(
      (file) =>
        file.path === current.path && layerFiles(file, 'staged') && layerFiles(file, 'unstaged'),
    ),
  );
  const comparing = hasBothLayers && current?.path === comparisonPath;
  const activeFile =
    current &&
    status.data?.files.find(
      (file) => file.path === current.path && layerFiles(file, current.layer),
    );
  const fullSource = resolveFullFileSource(current?.layer, activeFile);
  const discarding = discard.isPending;
  const discardDescription = (layer: GitFileDiscardRequest['targets'][number]['layer']) =>
    t(layer === 'staged' && !tree.head ? 'files.discardFirstStaged' : `files.discardMode.${layer}`);

  const openDiscard = (button: HTMLButtonElement, targets: GitFileDiscardRequest['targets']) => {
    discardTrigger.current = button;
    discard.reset();
    setDiscardTargets(targets);
  };
  const handleDiscard = async () => {
    if (!discardTargets || discarding) return;
    onBusy(true);
    try {
      await discard.mutateAsync({ targets: discardTargets });
      showToast?.(t('files.discardDone'), 'success');
      setDiscardTargets(undefined);
    } catch {
      // The mutation retains the error for the confirmation dialog.
    } finally {
      onRefreshAll?.();
      onBusy(false);
    }
  };

  if (!available) return <p className="git-feedback">{t('worktree.notReady')}</p>;
  if (!status.data || status.error)
    return <GitQueryFeedback error={status.error} retry={() => void status.refetch()} />;

  const fileCount = status.data.files.length;
  const staged = groups[0]?.files.length ?? 0;
  const commitDisabled =
    busy || pending.isPending || pending.isError || Boolean(pending.data?.items.length);
  const fileActionsDisabled = commitDisabled || discarding || fileIndex.isPending;
  const allDiscardTargets = collectAllDiscardTargets(status.data.files);

  return (
    <div className="git-files-view">
      <div className="git-files-toolbar" ref={toolbar} tabIndex={-1}>
        <div className="git-files-counts">
          <span>{t('files.changed', { count: fileCount })}</span>
          {staged > 0 ? (
            <Badge variant="success">{t('commit.stagedCount', { count: staged })}</Badge>
          ) : null}
          {allDiscardTargets.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
              disabled={fileActionsDisabled}
              onClick={(event) => openDiscard(event.currentTarget, allDiscardTargets)}
            >
              <Trash2 className="w-3 h-3 mr-1" aria-hidden="true" />
              <span>{t('files.discardMany')}</span>
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center">
            <AppTooltip
              content={quickCommit.phase === 'idle' ? t('commit.aiTooltip') : undefined}
              side="top"
            >
              <Button
                type="button"
                size="sm"
                className="rounded-r-none border-r border-primary-foreground/20"

                disabled={
                  commitDisabled ||
                  quickCommitBusy ||
                  conflictFiles.length > 0 ||
                  (quickCommit.phase === 'idle' && fileCount === 0)
                }
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  quickCommit.start();
                }}
              >
                {quickCommitBusy ? (
                  <LoaderCircle
                    className="animate-spin"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />
                ) : (
                  <Sparkles data-icon="inline-start" aria-hidden="true" />
                )}
                <span>
                  {quickCommit.phase === 'generating'
                    ? t('commit.quickGenerating')
                    : quickCommit.phase === 'committing'
                      ? t('commit.quickCommitting')
                      : t('commit.ai')}
                </span>
              </Button>
            </AppTooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  className="rounded-l-none px-1.5"
                  disabled={
                    quickCommit.phase === 'committing' ||
                    (quickCommit.phase === 'idle' && commitDisabled)
                  }
                  aria-label={t('commit.moreOptions')}
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {quickCommit.phase === 'generating' ? (
                  <DropdownMenuItem onSelect={() => quickCommit.cancelGeneration()}>
                    <X className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('commit.quickCancelGenerate')}</span>
                  </DropdownMenuItem>
                ) : (
                  <>
                    <DropdownMenuItem
                      disabled={fileCount === 0 || conflictFiles.length > 0}
                      onSelect={() => quickCommit.start()}
                    >
                      <Sparkles className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('commit.quickMenuAction')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => review.start()}>
                      <Sparkles className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('commit.multiPlanMenuAction')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => review.startManual()}>
                      <GitCommitHorizontal className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('commit.manualMenuAction')}</span>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {pending.isError ? (
        <div className="git-feedback" role="alert">
          <p>{t('multi.pendingUnknown')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void pending.refetch()}>
            {t('board.retry')}
          </Button>
        </div>
      ) : null}
      {pending.data?.items.map((item) => (
        <div key={item.operationId} className="git-feedback" role="alert">
          <p>{t('multi.pending')}</p>
          {item.state === 'recovery_required' ? <p>{t('multi.manualRecovery')}</p> : null}
          {recovery.error ? (
            <p>{translateError(recovery.error, t('errors.planRecovery'))}</p>
          ) : null}
          {abandonment.error ? (
            <p>{translateError(abandonment.error, t('errors.planRecovery'))}</p>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={
              busy ||
              recovery.isPending ||
              abandonment.isPending ||
              Boolean(recovery.error) ||
              item.state === 'aborting' ||
              item.state === 'recovery_required'
            }
            onClick={() => {
              onBusy(true);
              void recovery
                .mutateAsync(item.operationId)
                .catch(() => {})
                .finally(() => onBusy(false));
            }}
          >
            {t(recovery.isPending ? 'multi.recovering' : 'multi.recover')}
          </Button>
          {item.state === 'prepared' || item.state === 'aborting' ? (
            <AppTooltip content={t('multi.abandonHint')} side="top">
              <Button
                type="button"
                size="sm"
                variant="outline"

                disabled={busy || abandonment.isPending || Boolean(abandonment.error)}
                onClick={() => {
                  onBusy(true);
                  void abandonment
                    .mutateAsync(item.operationId)
                    .catch(() => {})
                    .finally(() => onBusy(false));
                }}
              >
                {t(abandonment.isPending ? 'multi.abandoning' : 'multi.abandon')}
              </Button>
            </AppTooltip>
          ) : null}
        </div>
      ))}
      {review.receipt ? (
        <AppTooltip content={review.receipt.join('\n')} side="top">
          <p className="git-files-receipt" role="status">
            <GitCommitHorizontal aria-hidden="true" />
            {t('multi.created', { count: review.receipt.length })}
          </p>
        </AppTooltip>
      ) : null}

      <div className="git-split git-files-split flex-1 min-h-0">
        <GitFileListPane
          cwd={tree.path}
          fileListRef={fileList}
          conflictFiles={conflictFiles}
          fileCount={fileCount}
          stagedCount={staged}
          groups={groups}
          current={current}
          fileIndexError={fileIndex.error}
          fileActionsDisabled={fileActionsDisabled}
          discardDescription={discardDescription}
          onSelect={choose}
          onToggleIndex={(path, layer) => {
            fileList.current?.focus({ preventScroll: true });
            choose({ path, layer });
            onBusy(true);
            void fileIndex
              .mutateAsync({ path, layer })
              .catch(() => {})
              .finally(() => onBusy(false));
          }}
          onOpenDiscard={openDiscard}
          onBusy={onBusy}
          onRefreshAll={async () => {
            await status.refetch();
            onRefreshAll?.();
          }}
          showToast={showToast}
        />

        <GitFileDetailPane
          reviewEnabled={visible && !busy && !quickCommitBusy && !discardTargets}
          projectId={projectId}
          treeId={tree.id}
          current={current}
          activeFile={activeFile}
          hasBothLayers={hasBothLayers}
          comparing={comparing}
          split={split}
          fullSource={fullSource}
          onSelectLayer={(path, layer) => {
            choose({ path, layer });
            setComparisonPath(undefined);
          }}
          onToggleComparing={(path) => setComparisonPath(comparing ? undefined : path)}
          onToggleSplit={() => setSplit(!split)}
          onOpenFile={onOpenFile}
          showToast={showToast}
        />
      </div>

      <GitQuickCommitDialog
        quick={quickCommit}
        fallbackBranch={tree.branch}
        restoreFocus={() => (trigger.current ?? toolbar.current)?.focus({ preventScroll: true })}
      />

      <GitMultiCommitDialog
        review={review}
        restoreFocus={() => (trigger.current ?? toolbar.current)?.focus({ preventScroll: true })}
      />

      {discardTargets && (
        <GitDiscardConfirmDialog
          targets={discardTargets}
          files={status.data.files}
          discarding={discarding}
          error={discard.error}
          discardDescription={discardDescription}
          discardTriggerRef={discardTrigger}
          toolbarRef={toolbar}
          onClose={() => setDiscardTargets(undefined)}
          onConfirm={() => void handleDiscard()}
        />
      )}
    </div>
  );
}
