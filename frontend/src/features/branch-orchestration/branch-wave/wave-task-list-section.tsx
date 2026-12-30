/**
 * @file 渲染分支编排波次的分组筛选条与任务卡片网格。
 * @implementation 展示每个分支任务的独占路径、云会话绑定、验证面板、追问发送、状态流转与关闭/重开操作。
 * @updated 2026-12-29T22:40:00-08:00
 */
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Hand,
  History,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import {
  groupTasksByBranch,
  parseBranchNameGroup,
  type BranchWaveDetail,
} from '@shared/branch-orchestration';
import {
  resolveCloudSessionNavigationTarget,
  type DesktopBrowserState,
} from '@shared/desktop/browser';
import { RemoteGitBadge, SessionJumpBadge } from './task-badges';
import { TaskVerificationPanel } from './task-verification-panel';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';
import { AppTooltip } from '@components/ui/tooltip';
export function WaveTaskListSection({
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
    softHiddenTaskIds,
    selectedBranchGroup,
    setSelectedBranchGroup,
    highlightedTaskId,
    copiedBranchTaskId,
    taskStatusLabel,
    remoteApprovingTaskId,
    resolveApproval,
    feedbackSendingTaskId,
    followUpDrafts,
    setFollowUpDrafts,
    sendingFollowUpTaskId,
    startVerifyTask,
    updateTaskStatus,
    launchCloud,
    closeTask,
    reopenTask,
    confirmCloseTaskId,
    setConfirmCloseTaskId,
    isGitActionPending,
    conflicts,
    openCoordinatorSession,
    setPendingConfirm,
    setLocalError,
    setActionNotice,
    setInspectedLogStream,
    setTimelineTaskFilterId,
    setViewMode,
  } = waveState;
  const {
    getEffectiveSessionUrl,
    handleOpenCloudSession,
    handleOpenCoordinatorSession,
    handleCopyBranchName,
    handleRemoteApproveLowRisk,
    handleTakeoverTab,
    handleReleaseAndResume,
    handleFeedbackFailure,
    handleSendFollowUp,
    handleLaunchWaveCloud,
    handleCloseTask,
    handleReopenTask,
  } = actions;
  return (
    <div className="space-y-2">
      {(() => {
        const visibleTasks = detail.tasks.filter((task) => !softHiddenTaskIds.has(task.id));
        const branchGroups = groupTasksByBranch(visibleTasks);
        const activeGroupKey =
          selectedBranchGroup &&
          branchGroups.some((bucket) => bucket.groupKey === selectedBranchGroup)
            ? selectedBranchGroup
            : null;
        const filteredTasks = activeGroupKey
          ? visibleTasks.filter(
              (task) => parseBranchNameGroup(task.branchName).groupKey === activeGroupKey,
            )
          : visibleTasks;
        return (
          <>
            {branchGroups.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1.5 pb-1">
                <Button
                  type="button"
                  size="xs"
                  variant={activeGroupKey === null ? 'secondary' : 'outline'}
                  className="font-mono tabular-nums whitespace-nowrap shrink-0"
                  onClick={() => setSelectedBranchGroup(null)}
                >
                  {t('branchWaves.branchGroupAll', { count: visibleTasks.length })}
                </Button>
                {branchGroups.map((bucket) => (
                  <Button
                    key={bucket.groupKey}
                    type="button"
                    size="xs"
                    variant={activeGroupKey === bucket.groupKey ? 'secondary' : 'outline'}
                    className="font-mono tabular-nums whitespace-nowrap shrink-0"
                    onClick={() => setSelectedBranchGroup(bucket.groupKey)}
                  >
                    {bucket.groupKey} ({bucket.tasks.length})
                  </Button>
                ))}
              </div>
            ) : null}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filteredTasks.map((task) => {
                const isClosed = task.status === 'closed';
                const branchGroup = parseBranchNameGroup(task.branchName);
                return (
                  <div
                    key={task.id}
                    data-branch-wave-task-id={task.id}
                    className={`rounded-md border p-3 space-y-2 bg-background transition-shadow ${
                      highlightedTaskId === task.id
                        ? 'border-primary ring-2 ring-primary/30'
                        : 'border-border'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <Badge
                          variant="secondary"
                          className="font-mono text-2xs whitespace-nowrap shrink-0"
                        >
                          {branchGroup.groupKey}
                        </Badge>
                        {branchGroup.taskCode ? (
                          <Badge
                            variant="outline"
                            className="font-mono text-2xs whitespace-nowrap shrink-0"
                          >
                            {branchGroup.taskCode}
                          </Badge>
                        ) : null}
                        <span className="text-sm font-medium">{task.title}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {task.branchName}
                        </span>
                        <AppTooltip
                          content={
                            copiedBranchTaskId === task.id
                              ? t('branchWaves.branchNameCopied')
                              : t('branchWaves.copyBranchName', {
                                  branch: task.branchName,
                                })
                          }
                        >
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('branchWaves.copyBranchName', {
                              branch: task.branchName,
                            })}
                            onClick={() => void handleCopyBranchName(task.id, task.branchName)}
                          >
                            {copiedBranchTaskId === task.id ? (
                              <Check className="h-3 w-3 text-primary" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3 w-3" aria-hidden="true" />
                            )}
                          </Button>
                        </AppTooltip>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <RemoteGitBadge task={task} />
                        <SessionJumpBadge
                          sessionUrl={getEffectiveSessionUrl(task)}
                          onOpen={() => void handleOpenCloudSession(task)}
                        />
                        <Badge variant="outline" className="whitespace-nowrap shrink-0">
                          {task.executor === 'cloud-web'
                            ? t('branchWaves.executor.cloud')
                            : t('branchWaves.executor.local')}
                        </Badge>
                        {task.cloudBinding ? (
                          <Badge
                            variant="outline"
                            className="tabular-nums whitespace-nowrap shrink-0"
                          >
                            {t('branchWaves.turnsBadge', {
                              current: task.cloudBinding.turnCount,
                              max: task.cloudBinding.maxTurns,
                            })}
                          </Badge>
                        ) : null}
                        <Badge
                          variant={
                            task.status === 'conflict_blocked' || task.status === 'needs_approval'
                              ? 'destructive'
                              : 'secondary'
                          }
                          className="whitespace-nowrap shrink-0"
                        >
                          {taskStatusLabel(task.status)}
                        </Badge>
                      </div>
                    </div>
                    {task.exclusivePaths.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {task.exclusivePaths.map((path) => (
                          <span
                            key={path}
                            className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground"
                          >
                            {path}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {task.gitState?.outOfScopeFiles && task.gitState.outOfScopeFiles.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-destructive">
                        <Badge variant="destructive" className="whitespace-nowrap shrink-0">
                          {t('branchWaves.outOfScopeBadge', {
                            count: task.gitState.outOfScopeFiles.length,
                          })}
                        </Badge>
                        <span className="font-mono truncate">
                          {task.gitState.outOfScopeFiles.slice(0, 3).join(', ')}
                        </span>
                      </div>
                    ) : null}

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          setTimelineTaskFilterId(task.id);
                          setViewMode('timeline');
                        }}
                      >
                        <History className="h-3 w-3 mr-1" aria-hidden="true" />
                        {t('branchWaves.timeline.filterByTask')}
                      </Button>
                    </div>
                    <TaskVerificationPanel
                      task={task}
                      isOpeningCoordinator={openCoordinatorSession.isPending}
                      onHandoffCoordinator={(tId, sId) =>
                        void handleOpenCoordinatorSession(detail.wave.id, {
                          taskId: tId,
                          streamId: sId,
                        })
                      }
                      snapshot={detail.taskVerifications?.[task.id]}
                      isFeedbackSending={feedbackSendingTaskId === task.id}
                      disableActions={isGitActionPending}
                      onOpenFullLog={(streamId, title) =>
                        setInspectedLogStream({ streamId, title })
                      }
                      onFeedbackFailure={() =>
                        void handleFeedbackFailure(detail.wave.id, task.id, task.branchName)
                      }
                    />

                    {task.pendingApproval ? (
                      <div className="rounded border border-destructive/40 bg-destructive/5 p-2.5 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-destructive">
                            {t('branchWaves.approvalHeading')}
                          </span>
                          <Badge variant="destructive" className="whitespace-nowrap shrink-0">
                            {t(`branchWaves.approvalRisk.${task.pendingApproval.riskLevel}`)}
                          </Badge>
                        </div>
                        <p className="text-muted-foreground">{task.pendingApproval.summary}</p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {task.pendingApproval.actions.map((act, idx) => (
                            <Badge
                              key={`${act.role}-${act.name}-${idx}`}
                              variant="outline"
                              className="font-mono text-2xs whitespace-nowrap shrink-0"
                            >
                              {act.name}
                            </Badge>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {task.cloudBinding?.tabId && task.pendingApproval.riskLevel === 'low' ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="default"
                              disabled={
                                remoteApprovingTaskId === task.id || resolveApproval.isPending
                              }
                              onClick={() => {
                                const approvalId = task.pendingApproval?.id;
                                if (approvalId) {
                                  void handleRemoteApproveLowRisk(
                                    detail.wave.id,
                                    task.id,
                                    task.branchName,
                                    approvalId,
                                  );
                                }
                              }}
                            >
                              <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                              {remoteApprovingTaskId === task.id
                                ? t('branchWaves.remoteApproving')
                                : t('branchWaves.remoteApproveLowRisk')}
                            </Button>
                          ) : null}
                          {task.cloudBinding?.tabId ? (
                            <Button
                              type="button"
                              size="xs"
                              variant={
                                task.pendingApproval.riskLevel === 'low' ? 'outline' : 'default'
                              }
                              onClick={() => {
                                const tabId = task.cloudBinding?.tabId;
                                if (tabId) void handleTakeoverTab(tabId);
                              }}
                            >
                              <Hand className="h-3 w-3 mr-1" aria-hidden="true" />
                              {t('branchWaves.takeoverSingleTab')}
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={resolveApproval.isPending}
                            onClick={() =>
                              void handleReleaseAndResume(
                                detail.wave.id,
                                task.id,
                                task.cloudBinding?.tabId,
                              )
                            }
                          >
                            {t('branchWaves.releaseAndResume')}
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    {!isClosed &&
                    task.status !== 'merged' &&
                    task.executor === 'cloud-web' &&
                    task.cloudBinding?.tabId &&
                    task.cloudBinding.turnCount < task.cloudBinding.maxTurns ? (
                      <div className="flex items-center gap-2 pt-0.5">
                        <Input
                          value={followUpDrafts[task.id] ?? ''}
                          onChange={(e) =>
                            setFollowUpDrafts((prev) => ({
                              ...prev,
                              [task.id]: e.target.value,
                            }))
                          }
                          placeholder={t('branchWaves.followUpPlaceholder')}
                          className="h-7 text-xs"
                          disabled={sendingFollowUpTaskId === task.id || isGitActionPending}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void handleSendFollowUp(detail.wave.id, task.id, task.branchName);
                            }
                          }}
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="shrink-0"
                          disabled={
                            sendingFollowUpTaskId === task.id ||
                            isGitActionPending ||
                            !(followUpDrafts[task.id] ?? '').trim()
                          }
                          onClick={() =>
                            void handleSendFollowUp(detail.wave.id, task.id, task.branchName)
                          }
                        >
                          <Send className="h-3 w-3 mr-1" aria-hidden="true" />
                          {sendingFollowUpTaskId === task.id
                            ? t('branchWaves.sendingFollowUp')
                            : t('branchWaves.sendFollowUp')}
                        </Button>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {!isClosed && task.status !== 'merged' && task.executor === 'cloud-web' ? (
                          <Button
                            type="button"
                            size="xs"
                            variant={
                              task.gitState?.remoteBranchExists === false ? 'default' : 'outline'
                            }
                            disabled={
                              launchCloud.isPending || isGitActionPending || conflicts.length > 0
                            }
                            onClick={() => void handleLaunchWaveCloud([task.id])}
                          >
                            <RotateCcw className="h-3 w-3 mr-1" aria-hidden="true" />
                            {task.cloudBinding?.tabId
                              ? t('branchWaves.relaunchSingleCloud')
                              : t('branchWaves.launchSingleCloud')}
                          </Button>
                        ) : null}
                        {!isClosed && task.status !== 'merged' ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={
                              isGitActionPending ||
                              task.status === 'verifying' ||
                              detail.taskVerifications?.[task.id]?.status === 'running'
                            }
                            onClick={() => {
                              const targetWaveId = detail.wave.id;
                              setLocalError(null);
                              setActionNotice(null);
                              setPendingConfirm(null);
                              void startVerifyTask
                                .mutateAsync({ waveId: targetWaveId, taskId: task.id })
                                .catch((err) => {
                                  setLocalError(
                                    err instanceof Error ? err.message : String(err),
                                    targetWaveId,
                                  );
                                });
                            }}
                          >
                            <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                            {task.status === 'verifying' ||
                            detail.taskVerifications?.[task.id]?.status === 'running'
                              ? t('branchWaves.verifyingTask')
                              : t('branchWaves.verifyTask')}
                          </Button>
                        ) : null}
                        {task.status === 'needs_human_review' ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            disabled={updateTaskStatus.isPending || isGitActionPending}
                            onClick={() => {
                              const targetWaveId = detail.wave.id;
                              setLocalError(null);
                              setActionNotice(null);
                              void updateTaskStatus
                                .mutateAsync({
                                  waveId: targetWaveId,
                                  taskId: task.id,
                                  status: 'verified',
                                })
                                .catch((err) => {
                                  setLocalError(
                                    err instanceof Error ? err.message : String(err),
                                    targetWaveId,
                                  );
                                });
                            }}
                          >
                            <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                            {t('branchWaves.approveHumanReview')}
                          </Button>
                        ) : null}
                        {(() => {
                          const navTarget = resolveCloudSessionNavigationTarget({
                            tabId: task.cloudBinding?.tabId,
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
                                ? t('cloudSessions.switchTab')
                                : t('branchWaves.openCloudSession')}
                            </Button>
                          );
                        })()}
                      </div>
                      {isClosed ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={reopenTask.isPending || isGitActionPending}
                          onClick={() => void handleReopenTask(detail.wave.id, task.id)}
                        >
                          {t('branchWaves.reopenTask')}
                        </Button>
                      ) : confirmCloseTaskId === task.id ? (
                        <div
                          className="flex flex-wrap items-center gap-1.5"
                          role="region"
                          aria-label={t('branchWaves.confirmCloseTask')}
                        >
                          <span className="text-2xs text-muted-foreground">
                            {t('branchWaves.confirmCloseHint')}
                          </span>
                          <Button
                            type="button"
                            size="xs"
                            variant="destructive"
                            disabled={closeTask.isPending || isGitActionPending}
                            onClick={() => void handleCloseTask(detail.wave.id, task.id)}
                          >
                            {t('branchWaves.confirmCloseTask')}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => setConfirmCloseTaskId(null)}
                          >
                            {t('branchWaves.cancelAction')}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={closeTask.isPending || isGitActionPending}
                          onClick={() => setConfirmCloseTaskId(task.id)}
                        >
                          {t('branchWaves.closeTask')}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        );
      })()}
    </div>
  );
}
