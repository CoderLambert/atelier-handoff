/**
 * @file 提供工作树删除与快照回收确认弹窗。
 * @implementation 区分 managed 与 external 工作树交互，支持未归档会话禁用 reclaim、脏目录转 --force 二次确认与安全分支联动删除。
 * @updated 2026-12-16T06:46:00-08:00
 */
import { useState } from 'react';
import { AlertTriangle, FolderGit2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import { RadioItem } from '@components/ui/radio-group';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { ApiError } from '@/api/client';
import { useUiTranslation } from '@/i18n';
import { useRemoveWorktree } from '@/use-query/git/use-remove-worktree';
import type { GitRemoveWorktreeMode, GitWorktree } from '@shared/git/git-workbench';
import { AppTooltip } from '@components/ui/tooltip';

export interface WorktreeRemoveDialogProps {
  open: boolean;
  projectId: string;
  worktree: GitWorktree;
  branchName: string | null;
  mainHeadBranch: string | null;
  onOpenChange: (open: boolean) => void;
  onRemoved: (worktreeId: string) => void;
  onBusy?: (busy: boolean) => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

function defaultManagedMode(worktree: GitWorktree): GitRemoveWorktreeMode {
  const canUseReclaim = worktree.state === 'ready' && worktree.allSessionsArchived !== false;
  if (canUseReclaim && worktree.branchMerged === false) return 'reclaim';
  return 'unbind_remove';
}

export function WorktreeRemoveDialog({
  open,
  projectId,
  worktree,
  branchName,
  mainHeadBranch,
  onOpenChange,
  onRemoved,
  onBusy,
  showToast,
}: WorktreeRemoveDialogProps) {
  const { t } = useUiTranslation('git');
  const removeMutation = useRemoveWorktree(projectId);

  const isManaged = worktree.scope === 'managed';
  const canUseReclaim =
    isManaged && worktree.state === 'ready' && worktree.allSessionsArchived !== false;
  const [mode, setMode] = useState<GitRemoveWorktreeMode>(() => defaultManagedMode(worktree));
  const [deleteBranch, setDeleteBranch] = useState(false);
  const [dirtyBlocked, setDirtyBlocked] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveBranch = branchName ?? worktree.branch;
  const isMainHead = Boolean(effectiveBranch && mainHeadBranch === effectiveBranch);
  const branchDisabledByReclaim = isManaged && mode === 'reclaim';
  const canToggleDeleteBranch = Boolean(effectiveBranch) && !isMainHead && !branchDisabledByReclaim;
  const submitting = removeMutation.isPending;

  const mapError = (error: unknown): string => {
    if (error instanceof ApiError) {
      switch (error.code) {
        case 'GIT_WORKTREE_PROTECTED':
          return t('errors.worktreeProtected');
        case 'GIT_WORKTREE_LOCKED':
          return t('errors.worktreeLocked');
        case 'GIT_WORKTREE_SESSIONS_UNARCHIVED':
          return t('errors.worktreeSessionsUnarchived');
        case 'GIT_DIRECTORY_BUSY':
          return t('errors.busy');
        case 'GIT_WORKTREE_DIRTY':
          return t('errors.worktreeDirty');
        case 'GIT_WORKTREE_MISSING':
          return t('errors.missing');
        case 'GIT_IGNORED_FILES':
          return t('errors.ignoredFiles');
        case 'GIT_WORKTREE_CHANGED':
          return t('errors.worktreeChanged');
        case 'GIT_SNAPSHOT_FAILED':
        case 'GIT_OPERATION_FAILED':
          return t('errors.snapshotFailed');
        default:
          return error.message || t('errors.failed');
      }
    }
    return error instanceof Error ? error.message : t('errors.failed');
  };

  const handleSubmit = async (force: boolean) => {
    setErrorMessage(null);
    onBusy?.(true);
    try {
      const result = await removeMutation.mutateAsync({
        worktreeId: worktree.id,
        body: {
          requestId: crypto.randomUUID(),
          ...(isManaged ? { mode } : {}),
          force,
          deleteBranch: canToggleDeleteBranch ? deleteBranch : false,
        },
      });
      if (result.action === 'reclaimed') {
        showToast?.(t('worktree.remove.successReclaimed'), 'success');
      } else if (result.branchDeleteError) {
        showToast?.(
          t('worktree.remove.branchDeletePartialFailed', { reason: result.branchDeleteError }),
          'error',
        );
      } else if (result.deletedBranch) {
        showToast?.(
          t('worktree.remove.successWithBranch', { branch: result.deletedBranch }),
          'success',
        );
      } else {
        showToast?.(t('worktree.remove.successRemoved'), 'success');
      }
      onRemoved(worktree.id);
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'GIT_WORKTREE_DIRTY') {
        setDirtyBlocked(true);
      } else {
        setErrorMessage(mapError(error));
      }
    } finally {
      onBusy?.(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{t('worktree.remove.title')}</span>
          </DialogTitle>
          <DialogDescription className="text-xs pt-1">
            {isManaged ? t('scope.managed') : t('scope.external')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="rounded-md border border-[var(--ui-border)] bg-[var(--ui-muted)]/40 p-2.5 space-y-1">
            {effectiveBranch && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ui-muted-foreground)]">
                  {t('worktree.remove.branchLabel')}
                </span>
                <span className="font-mono font-medium truncate">{effectiveBranch}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--ui-muted-foreground)]">
                {t('worktree.remove.pathLabel')}
              </span>
              <AppTooltip content={worktree.path} side="top">
                <span className="font-mono truncate max-w-[280px]">{worktree.path}</span>
              </AppTooltip>
            </div>
            {isManaged && typeof worktree.sessionCount === 'number' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ui-muted-foreground)]">
                  {t('worktree.remove.typeLabel')}
                </span>
                <span>
                  {worktree.sessionCount === 0
                    ? t('worktree.remove.sessionsNone')
                    : t('worktree.remove.sessionsSummary', {
                        count: worktree.sessionCount,
                        status:
                          worktree.allSessionsArchived === false
                            ? t('worktree.remove.sessionsHasActive')
                            : t('worktree.remove.sessionsAllArchived'),
                      })}
                </span>
              </div>
            )}
            {isManaged && typeof worktree.branchMerged === 'boolean' && (
              <div className="text-[var(--ui-muted-foreground)]">
                {worktree.branchMerged
                  ? t('worktree.remove.branchMerged')
                  : t('worktree.remove.branchUnmerged')}
              </div>
            )}
          </div>

          {isManaged ? (
            <div
              className="space-y-2"
              role="radiogroup"
              aria-label={t('worktree.remove.modeLabel')}
            >
              <div className="font-medium">{t('worktree.remove.modeLabel')}</div>
              {worktree.state === 'ready' && (
                <label
                  className={`flex items-start gap-2 rounded-md border border-[var(--ui-border)] p-2.5 ${
                    canUseReclaim ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                  }`}
                >
                  <RadioItem
                    value="reclaim"
                    checked={mode === 'reclaim'}
                    disabled={!canUseReclaim || submitting}
                    optionValues={['reclaim', 'unbind_remove']}
                    optionIndex={0}
                    tabIndex={mode === 'reclaim' ? 0 : -1}
                    onSelectValue={() => {
                      setMode('reclaim');
                      setDeleteBranch(false);
                      setDirtyBlocked(false);
                      setErrorMessage(null);
                    }}
                    className="mt-0.5"
                  />
                  <div className="space-y-0.5">
                    <div className="font-medium">{t('worktree.remove.modeReclaim')}</div>
                    <div className="text-[var(--ui-muted-foreground)]">
                      {canUseReclaim
                        ? t('worktree.remove.modeReclaimDesc')
                        : worktree.sessionCount === 0
                          ? t('worktree.remove.modeReclaimDisabledNoSessions')
                          : t('worktree.remove.modeReclaimDisabledUnarchived', {
                              count: worktree.unarchivedSessionCount ?? worktree.sessionCount ?? 1,
                            })}
                    </div>
                  </div>
                </label>
              )}

              <label className="flex items-start gap-2 rounded-md border border-[var(--ui-border)] p-2.5 cursor-pointer">
                <RadioItem
                  value="unbind_remove"
                  checked={mode === 'unbind_remove'}
                  disabled={submitting}
                  optionValues={
                    worktree.state === 'ready' ? ['reclaim', 'unbind_remove'] : ['unbind_remove']
                  }
                  optionIndex={worktree.state === 'ready' ? 1 : 0}
                  tabIndex={mode === 'unbind_remove' ? 0 : -1}
                  onSelectValue={() => {
                    setMode('unbind_remove');
                    setDirtyBlocked(false);
                    setErrorMessage(null);
                  }}
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <div className="font-medium">{t('worktree.remove.modeUnbindRemove')}</div>
                  <div className="text-[var(--ui-muted-foreground)]">
                    {t('worktree.remove.modeUnbindRemoveDesc')}
                  </div>
                </div>
              </label>

              {mode === 'unbind_remove' && worktree.branchMerged === false && (
                <div className="flex items-start gap-2 rounded-md border border-[var(--ui-warning)]/40 bg-[var(--ui-warning)]/10 p-2 text-[var(--ui-warning)]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden={true} />
                  <span>{t('worktree.remove.unmergedWarning')}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[var(--ui-muted-foreground)]">
              {t('worktree.remove.externalNotice')}
            </p>
          )}

          {effectiveBranch && (
            <div className="space-y-1">
              <label
                className={`flex items-center gap-2 ${
                  canToggleDeleteBranch ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                }`}
              >
                <Checkbox
                  checked={canToggleDeleteBranch && deleteBranch}
                  disabled={!canToggleDeleteBranch || submitting}
                  onCheckedChange={setDeleteBranch}
                />
                <span>{t('worktree.remove.deleteBranch', { branch: effectiveBranch })}</span>
              </label>
              {isMainHead && (
                <p className="text-[var(--ui-muted-foreground)] pl-5">
                  {t('worktree.remove.deleteBranchMainHeadDisabled')}
                </p>
              )}
              {!isMainHead && branchDisabledByReclaim && (
                <p className="text-[var(--ui-muted-foreground)] pl-5">
                  {t('worktree.remove.deleteBranchReclaimDisabled')}
                </p>
              )}
            </div>
          )}

          {dirtyBlocked && (
            <div className="flex items-start gap-2 rounded-md border border-[var(--ui-destructive)]/40 bg-[var(--ui-destructive)]/10 p-2.5 text-[var(--ui-destructive)]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden={true} />
              <span>{t('worktree.remove.dirtyWarning')}</span>
            </div>
          )}

          {errorMessage && (
            <div className="rounded-md border border-[var(--ui-destructive)]/40 bg-[var(--ui-destructive)]/10 p-2.5 text-[var(--ui-destructive)]">
              {errorMessage}
            </div>
          )}
        </div>

        <DialogFooter className="mt-4 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            {t('actions.cancel')}
          </Button>
          {dirtyBlocked ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={submitting}
              onClick={() => void handleSubmit(true)}
            >
              {submitting ? t('worktree.remove.removing') : t('worktree.remove.confirmForce')}
            </Button>
          ) : (
            <Button
              type="button"
              variant={isManaged && mode === 'reclaim' ? 'default' : 'destructive'}
              size="sm"
              disabled={submitting}
              onClick={() => void handleSubmit(false)}
            >
              {submitting
                ? t('worktree.remove.removing')
                : isManaged && mode === 'reclaim'
                  ? t('worktree.remove.confirmReclaim')
                  : t('worktree.remove.confirm')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
