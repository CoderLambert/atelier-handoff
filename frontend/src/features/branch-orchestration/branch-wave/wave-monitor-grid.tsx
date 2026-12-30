/**
 * @file 渲染分支编排工作台的云会话实时监控网格视图。
 * @implementation 展示已绑定云任务的缩略图、轮询状态、审批快捷处理、接管标签页与恢复继续操作。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { ExternalLink, Hand, ShieldCheck } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { EmptyState } from '@components/ui/empty-state';
import type { BranchWaveDetail } from '@shared/branch-orchestration';
import {
  resolveCloudSessionNavigationTarget,
  type DesktopBrowserState,
} from '@shared/desktop/browser';
import { RemoteGitBadge, SessionJumpBadge } from './task-badges';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';
import { AppTooltip } from '@components/ui/tooltip';

export function WaveMonitorGrid({
  detail,
  state,
  waveState,
  actions,
}: {
  detail: BranchWaveDetail;
  state?: DesktopBrowserState;
  waveState: BranchWaveState;
  actions: BranchWaveActions;
}) {
  const {
    t,
    boundCloudTasks,
    thumbnailsByTask,
    pollFeedbackByTask,
    remoteApprovingTaskId,
    resolveApproval,
    taskStatusLabel,
  } = waveState;
  const {
    getEffectiveSessionUrl,
    handleOpenCloudSession,
    handleRemoteApproveLowRisk,
    handleTakeoverTab,
    handleReleaseAndResume,
  } = actions;

  return boundCloudTasks.length === 0 ? (
    <EmptyState
      title={t('branchWaves.viewMode.monitor')}
      description={t('branchWaves.monitorEmpty')}
    />
  ) : (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {boundCloudTasks.map((task) => {
        const tabId = task.cloudBinding?.tabId;
        const thumb = thumbnailsByTask[task.id];
        const validThumb = thumb && thumb.waveId === detail.wave.id ? thumb : null;
        const feedback = pollFeedbackByTask[task.id];
        const validFeedback = feedback && feedback.waveId === detail.wave.id ? feedback : null;
        const approval = task.pendingApproval;
        return (
          <div
            key={task.id}
            className="rounded-md border border-border bg-card p-2.5 space-y-2 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">{task.title}</div>
                <div className="text-2xs font-mono text-muted-foreground truncate">
                  {task.branchName}
                </div>
                {true ? (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    <RemoteGitBadge task={task} />
                    <SessionJumpBadge
                      sessionUrl={getEffectiveSessionUrl(task)}
                      onOpen={() => void handleOpenCloudSession(task)}
                    />
                  </div>
                ) : null}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {task.cloudBinding ? (
                  <Badge
                    variant="outline"
                    className="tabular-nums whitespace-nowrap shrink-0 text-2xs"
                  >
                    {t('branchWaves.turnsBadge', {
                      current: task.cloudBinding.turnCount,
                      max: task.cloudBinding.maxTurns,
                    })}
                  </Badge>
                ) : null}
                <Badge
                  variant={
                    task.status === 'needs_approval' || task.status === 'conflict_blocked'
                      ? 'destructive'
                      : 'secondary'
                  }
                  className="whitespace-nowrap shrink-0"
                >
                  {taskStatusLabel(task.status)}
                </Badge>
              </div>
            </div>

            <div className="aspect-video w-full rounded border border-border bg-muted/30 overflow-hidden flex items-center justify-center">
              {validThumb ? (
                <img
                  src={validThumb.dataUrl}
                  alt={task.branchName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span
                  className={
                    validFeedback?.pollErrorKind &&
                    validFeedback.pollErrorKind !== 'human_controlled'
                      ? 'text-xs text-destructive px-3 text-center'
                      : 'text-xs text-muted-foreground px-3 text-center'
                  }
                >
                  {validFeedback?.message ?? t('branchWaves.noThumbnail')}
                </span>
              )}
            </div>
            {validThumb && validFeedback ? (
              <AppTooltip content={validFeedback.message}>
                <p className="text-2xs text-muted-foreground truncate">{validFeedback.message}</p>
              </AppTooltip>
            ) : null}

            {approval ? (
              <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-destructive">
                    {t('branchWaves.approvalHeading')}
                  </span>
                  <Badge variant="destructive" className="whitespace-nowrap shrink-0">
                    {t(`branchWaves.approvalRisk.${approval.riskLevel}`)}
                  </Badge>
                </div>
                <p className="text-muted-foreground line-clamp-2">{approval.summary}</p>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {(() => {
                  const navTarget = resolveCloudSessionNavigationTarget({
                    tabId,
                    sessionUrl: getEffectiveSessionUrl(task),
                    openTabs: state?.tabs ?? [],
                  });
                  if (navTarget.kind === 'none') return null;
                  return (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void handleOpenCloudSession(task)}
                    >
                      <ExternalLink className="h-3 w-3 mr-1" aria-hidden="true" />
                      {navTarget.kind === 'select-tab'
                        ? t('branchWaves.focusLiveTab')
                        : t('branchWaves.openCloudSession')}
                    </Button>
                  );
                })()}
                {tabId && approval && approval.riskLevel === 'low' ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    disabled={remoteApprovingTaskId === task.id || resolveApproval.isPending}
                    onClick={() =>
                      void handleRemoteApproveLowRisk(
                        detail.wave.id,
                        task.id,
                        task.branchName,
                        approval.id,
                      )
                    }
                  >
                    <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                    {remoteApprovingTaskId === task.id
                      ? t('branchWaves.remoteApproving')
                      : t('branchWaves.remoteApproveLowRisk')}
                  </Button>
                ) : null}
                {tabId ? (
                  <Button
                    type="button"
                    size="xs"
                    variant={approval && approval.riskLevel !== 'low' ? 'default' : 'outline'}
                    onClick={() => void handleTakeoverTab(tabId)}
                  >
                    <Hand className="h-3 w-3 mr-1" aria-hidden="true" />
                    {t('branchWaves.takeoverSingleTab')}
                  </Button>
                ) : null}
              </div>
              {approval || task.status === 'needs_human_auth' ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={resolveApproval.isPending}
                  onClick={() => void handleReleaseAndResume(detail.wave.id, task.id, tabId)}
                >
                  {t('branchWaves.releaseAndResume')}
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
