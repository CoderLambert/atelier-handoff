/**
 * @file 渲染波次详情顶部紧凑工具栏、收纳次级操作菜单及按需展开的预检/协调/演练/文档变更提示区。
 * @implementation 将原先多层堆叠的波次标题条、绿态预检条与空闲协调条收敛为单行操作栏与「更多操作」菜单，仅在存在阻塞、漂移或进行中任务时按需展开告警与流式面板。
 * @updated 2027-01-02T12:55:00+08:00
 */
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  FileDiff,
  GitMerge,
  Radio,
  RefreshCw,
  RotateCcw,
  TerminalSquare,
  Trash2,
} from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import type { BranchWaveDetail } from '@shared/branch-orchestration';
import { SegmentedRadioGroup } from '@/app/browser/segmented-radio-group';
import { DocDiffPlanPanel } from './doc-diff-plan-panel';
import { WaveCoordinationBar } from './wave-coordination-bar';
import { WaveDryRunPanel } from './wave-dry-run-panel';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';

export function WaveHeaderPanels({
  detail,
  waveState,
  actions,
  section = 'all',
}: {
  detail: BranchWaveDetail;
  waveState: BranchWaveState;
  actions: BranchWaveActions;
  section?: 'toolbar' | 'alerts' | 'all';
}) {
  const {
    t,
    viewMode,
    setViewMode,
    conflicts,
    preflight,
    syncLocalParent,
    preflightResult,
    setPreflightWaveId,
    isWaveDryRunning,
    isGitActionPending,
    mergedTasks,
    pendingCleanup,
    activeConfirm,
    setPendingConfirm,
    actionNotice,
    setActionNotice,
    setLocalError,
    copiedCmd,
    setCopiedCmd,
    softHiddenTaskIds,
    cleanupMerged,
    verifiedTasks,
    activeDocDiffPlan,
    docDeltaSelected,
    setDocDeltaSelected,
    docDeltaPrompts,
    setDocDeltaPrompts,
    setDocDiffPlan,
    boundCloudTasks,
    pollCloud,
    planDocDiff,
    dispatchDocDelta,
    startDryRunMerge,
    rollbackMerge,
    deleteWave,
    openCoordinatorSession,
    startParentSync,
    setInspectedLogStream,
  } = waveState;
  const {
    handlePollCloud,
    handleScanDocDiff,
    handleDispatchDocDelta,
    scheduleCleanupMerged,
    cancelPendingCleanup,
    handleCopyCommand,
    handleOpenCoordinatorSession,
    handleStartParentSync,
  } = actions;

  const outdatedCount = detail.parentSyncStatus?.outdatedTaskIds.length ?? 0;
  const activeTaskCount = detail.tasks.filter(
    (task) => task.status !== 'merged' && task.status !== 'closed',
  ).length;
  const hasCoordinator = Boolean(detail.wave.coordinatorSessionId);
  const showCoordinationInline = outdatedCount > 0 || Boolean(detail.latestParentSync);

  return (
    <div className="space-y-2">
      {section !== 'alerts' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <Badge
              variant="outline"
              className="font-mono text-xs tabular-nums whitespace-nowrap shrink-0"
            >
              {detail.wave.parentBranch} @ {detail.wave.baseCommit.slice(0, 8)}
            </Badge>
            {detail.wave.checkpointCommit ? (
              <Badge
                variant="secondary"
                className="font-mono text-2xs tabular-nums whitespace-nowrap shrink-0"
              >
                {t('branchWaves.checkpointCommit', {
                  sha: detail.wave.checkpointCommit.slice(0, 8),
                })}
              </Badge>
            ) : null}
            {preflightResult?.ok ? (
              <Badge
                variant="secondary"
                className="gap-1 text-2xs whitespace-nowrap shrink-0 text-foreground"
              >
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                {t('branchWaves.preflightReadyShort')}
              </Badge>
            ) : preflightResult && !preflightResult.ok ? (
              <Badge
                variant="destructive"
                className="gap-1 text-2xs tabular-nums whitespace-nowrap shrink-0"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                {preflightResult.behindCount > 0 && preflightResult.aheadCount === 0
                  ? t('branchWaves.preflightBehindShort', { count: preflightResult.behindCount })
                  : t('branchWaves.preflightBlockedShort')}
              </Badge>
            ) : null}
            {boundCloudTasks.length > 0 ? (
              <Badge
                variant="outline"
                className="gap-1 text-2xs text-muted-foreground whitespace-nowrap shrink-0"
              >
                <Radio className="h-3 w-3" aria-hidden="true" />
                {t('branchWaves.backgroundAutoScheduled')}
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <SegmentedRadioGroup
              ariaLabel={t('branchWaves.viewModeLabel')}
              size="xs"
              value={viewMode}
              options={[
                { value: 'board', label: t('branchWaves.viewMode.board') },
                { value: 'monitor', label: t('branchWaves.viewMode.monitor') },
                { value: 'timeline', label: t('branchWaves.viewMode.timeline') },
              ]}
              onChange={setViewMode}
            />
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={preflight.isPending}
              onClick={() => {
                setLocalError(null);
                setCopiedCmd(false);
                const targetWaveId = detail.wave.id;
                setPreflightWaveId(targetWaveId);
                void preflight.mutateAsync(targetWaveId).catch((err) => {
                  setLocalError(err instanceof Error ? err.message : String(err), targetWaveId);
                });
              }}
            >
              <RefreshCw
                className={`h-3 w-3 mr-1${preflight.isPending ? ' animate-spin' : ''}`}
                aria-hidden="true"
              />
              {preflight.isPending
                ? t('branchWaves.preflightChecking')
                : t('branchWaves.runPreflight')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={verifiedTasks.length > 0 ? 'secondary' : 'outline'}
              disabled={isGitActionPending || verifiedTasks.length === 0}
              onClick={() => {
                setLocalError(null);
                setActionNotice(null);
                setPendingConfirm(null);
                const targetWaveId = detail.wave.id;
                void startDryRunMerge.mutateAsync({ waveId: targetWaveId }).catch((err) => {
                  setLocalError(err instanceof Error ? err.message : String(err), targetWaveId);
                });
              }}
            >
              <GitMerge className="h-3 w-3 mr-1" aria-hidden="true" />
              {isWaveDryRunning ? t('branchWaves.dryRunningMerge') : t('branchWaves.dryRunMerge')}
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="xs" variant="outline">
                  <span>{t('branchWaves.moreActions')}</span>
                  <ChevronDown className="h-3 w-3 ml-1" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {boundCloudTasks.length > 0 ? (
                  <DropdownMenuItem
                    disabled={pollCloud.isPending || isGitActionPending}
                    onSelect={() =>
                      void handlePollCloud(detail.wave.id, viewMode === 'monitor', false)
                    }
                  >
                    <Eye aria-hidden="true" />
                    <span>
                      {pollCloud.isPending
                        ? t('branchWaves.pollingCloud')
                        : t('branchWaves.pollCloudNow')}
                    </span>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  disabled={openCoordinatorSession.isPending}
                  onSelect={() => void handleOpenCoordinatorSession(detail.wave.id)}
                >
                  <TerminalSquare aria-hidden="true" />
                  <span>
                    {openCoordinatorSession.isPending
                      ? t('branchWaves.coordination.openingSession')
                      : hasCoordinator
                        ? t('branchWaves.coordination.openSession')
                        : t('branchWaves.coordination.createSession')}
                  </span>
                </DropdownMenuItem>
                {activeTaskCount > 0 ? (
                  <DropdownMenuItem
                    disabled={
                      startParentSync.isPending || detail.latestParentSync?.status === 'running'
                    }
                    onSelect={() =>
                      void handleStartParentSync(detail.wave.id, { reverifyAfterSync: false })
                    }
                  >
                    <GitMerge aria-hidden="true" />
                    <span>
                      {startParentSync.isPending || detail.latestParentSync?.status === 'running'
                        ? t('branchWaves.coordination.syncingParent')
                        : t('branchWaves.coordination.syncParentAction')}
                    </span>
                  </DropdownMenuItem>
                ) : null}
                {detail.wave.designDocPath ? (
                  <DropdownMenuItem
                    disabled={planDocDiff.isPending || isGitActionPending}
                    onSelect={() => void handleScanDocDiff(detail.wave.id)}
                  >
                    <FileDiff aria-hidden="true" />
                    <span>
                      {planDocDiff.isPending
                        ? t('branchWaves.scanningDocDiff')
                        : t('branchWaves.scanDocDiff')}
                    </span>
                  </DropdownMenuItem>
                ) : null}
                {mergedTasks.length > 0 && softHiddenTaskIds.size === 0 ? (
                  <DropdownMenuItem
                    disabled={cleanupMerged.isPending || isGitActionPending}
                    onSelect={() =>
                      scheduleCleanupMerged(
                        detail.wave.id,
                        mergedTasks.map((item) => item.id),
                      )
                    }
                  >
                    <Trash2 aria-hidden="true" />
                    <span>{t('branchWaves.cleanupMerged', { count: mergedTasks.length })}</span>
                  </DropdownMenuItem>
                ) : null}
                {detail.wave.checkpointCommit ? (
                  <DropdownMenuItem
                    disabled={isGitActionPending}
                    onSelect={() => {
                      setLocalError(null);
                      setPendingConfirm((cur) =>
                        cur?.waveId === detail.wave.id && cur.kind === 'rollback'
                          ? null
                          : { waveId: detail.wave.id, kind: 'rollback' },
                      );
                    }}
                  >
                    <RotateCcw aria-hidden="true" />
                    <span>
                      {rollbackMerge.isPending
                        ? t('branchWaves.rollingBackMerge')
                        : t('branchWaves.rollbackMerge')}
                    </span>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={deleteWave.isPending || isGitActionPending}
                  className="text-destructive focus:text-destructive"
                  onSelect={() => {
                    setLocalError(null);
                    preflight.reset();
                    syncLocalParent.reset();
                    setPreflightWaveId(null);
                    setPendingConfirm(null);
                    setActionNotice(null);
                    setCopiedCmd(false);
                    void deleteWave.mutateAsync(detail.wave.id).catch((err) => {
                      setLocalError(err instanceof Error ? err.message : String(err));
                    });
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  <span>{t('branchWaves.deleteWave')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      ) : null}

      {section !== 'toolbar' ? (
        <>
          {activeConfirm === 'rollback' ? (
            <div
              className="rounded-md border border-border bg-muted/25 p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
              role="region"
              aria-live="polite"
            >
              <span className="text-foreground">
                {t('branchWaves.confirmRollbackPrompt', {
                  sha: (detail.wave.checkpointCommit ?? '').slice(0, 8),
                })}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={isGitActionPending}
                  onClick={() => setPendingConfirm(null)}
                >
                  {t('branchWaves.cancelAction')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  disabled={isGitActionPending}
                  onClick={() => {
                    const targetWaveId = detail.wave.id;
                    setPendingConfirm(null);
                    setLocalError(null);
                    setActionNotice(null);
                    void rollbackMerge
                      .mutateAsync({ waveId: targetWaveId, payload: { strategy: 'revert' } })
                      .then((res) => {
                        setActionNotice(
                          t('branchWaves.rollbackSuccess', {
                            count: res.revertedCommits.length,
                          }),
                          targetWaveId,
                        );
                      })
                      .catch((err) => {
                        setLocalError(
                          err instanceof Error ? err.message : String(err),
                          targetWaveId,
                        );
                      });
                  }}
                >
                  {t('branchWaves.confirmRollbackAction')}
                </Button>
              </div>
            </div>
          ) : null}

          {preflightResult && !preflightResult.ok ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 px-2.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
                <span className="text-destructive">
                  {t('branchWaves.preflightBlocked', {
                    message: preflightResult.issues[0]?.message ?? '',
                  })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {preflightResult.behindCount > 0 && preflightResult.aheadCount === 0 ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    disabled={
                      syncLocalParent.isPending || preflight.isPending || isGitActionPending
                    }
                    onClick={() => {
                      const targetWaveId = detail.wave.id;
                      setLocalError(null);
                      setActionNotice(null);
                      setPreflightWaveId(targetWaveId);
                      void syncLocalParent
                        .mutateAsync(targetWaveId)
                        .then((res) => {
                          setActionNotice(
                            t('branchWaves.syncLocalParentSuccess', {
                              branch: res.parentBranch,
                              sha: res.newHead.slice(0, 8),
                            }),
                            targetWaveId,
                          );
                        })
                        .catch((err) => {
                          setLocalError(
                            err instanceof Error ? err.message : String(err),
                            targetWaveId,
                          );
                        });
                    }}
                  >
                    <RefreshCw
                      className={`h-3 w-3 mr-1${syncLocalParent.isPending ? ' animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {syncLocalParent.isPending
                      ? t('branchWaves.syncingLocalParent')
                      : t('branchWaves.syncLocalParent')}
                  </Button>
                ) : null}
                {preflightResult.issues[0]?.suggestedCommand ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const cmd = preflightResult.issues[0]?.suggestedCommand;
                      if (cmd) void handleCopyCommand(cmd);
                    }}
                  >
                    <Copy className="h-3 w-3 mr-1" aria-hidden="true" />
                    {copiedCmd ? t('branchWaves.copiedCommand') : t('branchWaves.copyCommand')}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {actionNotice ? (
            <div className="rounded-md border border-border bg-muted/20 px-2.5 py-2 text-xs flex items-center gap-2 text-foreground">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{actionNotice}</span>
            </div>
          ) : null}

          <WaveDryRunPanel
            snapshot={detail.latestDryRun}
            onOpenFullLog={(streamId, title) => setInspectedLogStream({ streamId, title })}
          />

          {conflicts.length > 0 ? (
            <div
              className="rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs space-y-1.5"
              role="alert"
            >
              <div className="flex items-center gap-1.5 font-medium text-destructive">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('branchWaves.conflictBanner', { count: conflicts.length })}</span>
              </div>
              <ul className="space-y-1 pl-5 list-disc text-foreground">
                {conflicts.map((conflict, idx) => (
                  <li key={`${conflict.taskAId}-${conflict.taskBId}-${idx}`} className="font-mono">
                    {conflict.taskAId} ({conflict.patternA}) ↔ {conflict.taskBId} (
                    {conflict.patternB})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {pendingCleanup && pendingCleanup.waveId === detail.wave.id ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
              <span>
                {t('branchWaves.cleanupUndoBanner', { count: pendingCleanup.taskIds.length })}
              </span>
              <Button type="button" size="xs" variant="secondary" onClick={cancelPendingCleanup}>
                {t('branchWaves.undoCleanup')}
              </Button>
            </div>
          ) : null}

          {activeDocDiffPlan ? (
            <DocDiffPlanPanel
              plan={activeDocDiffPlan}
              selectedByTaskId={docDeltaSelected}
              promptsByTaskId={docDeltaPrompts}
              isDispatching={dispatchDocDelta.isPending}
              onToggleTask={(taskId) =>
                setDocDeltaSelected((prev) => ({
                  ...prev,
                  [taskId]: !prev[taskId],
                }))
              }
              onChangePrompt={(taskId, value) =>
                setDocDeltaPrompts((prev) => ({
                  ...prev,
                  [taskId]: value,
                }))
              }
              onDispatch={() => void handleDispatchDocDelta(detail.wave.id)}
              onDismiss={() => setDocDiffPlan(null)}
            />
          ) : null}

          {showCoordinationInline ? (
            <WaveCoordinationBar
              detail={detail}
              isOpeningCoordinator={openCoordinatorSession.isPending}
              isStartingParentSync={startParentSync.isPending}
              onOpenCoordinatorSession={() => void handleOpenCoordinatorSession(detail.wave.id)}
              onStartParentSync={(opts) => void handleStartParentSync(detail.wave.id, opts)}
              onOpenFullLog={(streamId, title) => setInspectedLogStream({ streamId, title })}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
