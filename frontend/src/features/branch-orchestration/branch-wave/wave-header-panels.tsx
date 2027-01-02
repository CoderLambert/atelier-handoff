/**
 * @file 渲染波次详情顶部概览条、视图切换器、清理撤销条、预检/演练/文档变更与协调控制栏。
 * @implementation 聚合并行波次的顶层状态徽章与跨分支操作面板，将卡片网格与监控网格留给下游子视图。
 * @updated 2027-01-02T12:25:00+08:00
 */
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  FileDiff,
  GitMerge,
  Radio,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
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
}: {
  detail: BranchWaveDetail;
  waveState: BranchWaveState;
  actions: BranchWaveActions;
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

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 bg-muted/20">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-sm font-semibold">{detail.wave.title}</span>
          <Badge variant="outline" className="font-mono whitespace-nowrap shrink-0">
            {detail.wave.parentBranch}
          </Badge>
          <Badge variant="secondary" className="font-mono tabular-nums whitespace-nowrap shrink-0">
            {t('branchWaves.baseCommit', { sha: detail.wave.baseCommit.slice(0, 8) })}
          </Badge>
          {detail.wave.checkpointCommit ? (
            <Badge variant="outline" className="font-mono tabular-nums whitespace-nowrap shrink-0">
              {t('branchWaves.checkpointCommit', {
                sha: detail.wave.checkpointCommit.slice(0, 8),
              })}
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          {boundCloudTasks.length > 0 ? (
            <>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={pollCloud.isPending || isGitActionPending}
                onClick={() => void handlePollCloud(detail.wave.id, viewMode === 'monitor', false)}
              >
                <Eye className="h-3 w-3 mr-1" aria-hidden="true" />
                {pollCloud.isPending
                  ? t('branchWaves.pollingCloud')
                  : t('branchWaves.pollCloudNow')}
              </Button>
              <Badge variant="outline" className="gap-1 whitespace-nowrap shrink-0">
                <Radio className="h-3 w-3" aria-hidden="true" />
                {t('branchWaves.backgroundAutoScheduled')}
              </Badge>
            </>
          ) : null}
          {detail.wave.designDocPath ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={planDocDiff.isPending || isGitActionPending}
              onClick={() => void handleScanDocDiff(detail.wave.id)}
            >
              <FileDiff className="h-3 w-3 mr-1" aria-hidden="true" />
              {planDocDiff.isPending
                ? t('branchWaves.scanningDocDiff')
                : t('branchWaves.scanDocDiff')}
            </Button>
          ) : null}
          {mergedTasks.length > 0 && softHiddenTaskIds.size === 0 ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={cleanupMerged.isPending || isGitActionPending}
              onClick={() =>
                scheduleCleanupMerged(
                  detail.wave.id,
                  mergedTasks.map((item) => item.id),
                )
              }
            >
              <Trash2 className="h-3 w-3 mr-1" aria-hidden="true" />
              {t('branchWaves.cleanupMerged', { count: mergedTasks.length })}
            </Button>
          ) : null}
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
            <RefreshCw className="h-3 w-3 mr-1" aria-hidden="true" />
            {preflight.isPending
              ? t('branchWaves.preflightChecking')
              : t('branchWaves.runPreflight')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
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
          {detail.wave.checkpointCommit ? (
            <Button
              type="button"
              size="xs"
              variant={activeConfirm === 'rollback' ? 'secondary' : 'outline'}
              disabled={isGitActionPending}
              onClick={() => {
                setLocalError(null);
                setPendingConfirm((cur) =>
                  cur?.waveId === detail.wave.id && cur.kind === 'rollback'
                    ? null
                    : { waveId: detail.wave.id, kind: 'rollback' },
                );
              }}
            >
              <RotateCcw className="h-3 w-3 mr-1" aria-hidden="true" />
              {rollbackMerge.isPending
                ? t('branchWaves.rollingBackMerge')
                : t('branchWaves.rollbackMerge')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('branchWaves.deleteWave')}
            disabled={deleteWave.isPending || isGitActionPending}
            onClick={() => {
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
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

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
                    setLocalError(err instanceof Error ? err.message : String(err), targetWaveId);
                  });
              }}
            >
              {t('branchWaves.confirmRollbackAction')}
            </Button>
          </div>
        </div>
      ) : null}

      {preflightResult ? (
        <div className="rounded-md border border-border p-2.5 text-xs flex flex-wrap items-center justify-between gap-2 bg-muted/15">
          <div className="flex items-center gap-2 min-w-0">
            {preflightResult.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            )}
            <span className={preflightResult.ok ? 'text-foreground' : 'text-destructive'}>
              {preflightResult.ok
                ? t('branchWaves.preflightOk', { ref: preflightResult.remoteRef })
                : t('branchWaves.preflightBlocked', {
                    message: preflightResult.issues[0]?.message ?? '',
                  })}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {!preflightResult.ok &&
            preflightResult.behindCount > 0 &&
            preflightResult.aheadCount === 0 ? (
              <Button
                type="button"
                size="xs"
                variant="default"
                disabled={syncLocalParent.isPending || preflight.isPending || isGitActionPending}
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
                      setLocalError(err instanceof Error ? err.message : String(err), targetWaveId);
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
        <div className="rounded-md border border-border bg-muted/20 p-2.5 text-xs flex items-center gap-2 text-foreground">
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
          className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-xs space-y-1.5"
          role="alert"
        >
          <div className="flex items-center gap-1.5 font-medium text-destructive">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('branchWaves.conflictBanner', { count: conflicts.length })}</span>
          </div>
          <ul className="space-y-1 pl-5 list-disc text-foreground">
            {conflicts.map((conflict, idx) => (
              <li key={`${conflict.taskAId}-${conflict.taskBId}-${idx}`} className="font-mono">
                {conflict.taskAId} ({conflict.patternA}) ↔ {conflict.taskBId} ({conflict.patternB})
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

      <WaveCoordinationBar
        detail={detail}
        isOpeningCoordinator={openCoordinatorSession.isPending}
        isStartingParentSync={startParentSync.isPending}
        onOpenCoordinatorSession={() => void handleOpenCoordinatorSession(detail.wave.id)}
        onStartParentSync={(opts) => void handleStartParentSync(detail.wave.id, opts)}
        onOpenFullLog={(streamId, title) => setInspectedLogStream({ streamId, title })}
      />
    </>
  );
}
