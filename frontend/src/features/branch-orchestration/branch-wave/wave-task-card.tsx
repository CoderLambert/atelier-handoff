/**
 * @file 渲染单个并行分支任务卡片：标题区前置验收操作、可折叠任务内容、可折叠独占路径、实时验证面板与追问区。
 * @implementation 从 WaveTaskListSection 拆分出单卡职责，确保高频验收/发射按钮固定在卡片顶部右上角，长路径列表默认最多展示 3 项，多行任务 Prompt 通过默认折叠面板按需展开。批量排队期间暂停单卡发射。突出原页重试。
 * @updated 2027-01-02T14:51:46+08:00
 */
import {
  Check,
  Copy,
  ExternalLink,
  Hand,
  History,
  MoreHorizontal,
  RotateCcw,
  Send,
  ShieldCheck,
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
import { Input } from '@components/ui/input';
import { AppTooltip } from '@components/ui/tooltip';
import {
  parseBranchNameGroup,
  retryablePrefillTab,
  type BranchTaskCard,
  type BranchWaveDetail,
} from '@shared/branch-orchestration';
import {
  resolveCloudSessionNavigationTarget,
  type DesktopBrowserState,
} from '@shared/desktop/browser';
import { RemoteGitBadge, SessionJumpBadge } from './task-badges';
import { TaskCardDetails } from './task-card-details';
import { TaskReviewButton } from './task-review-button';
import { TaskVerificationPanel } from './task-verification-panel';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';

export interface WaveTaskCardProps {
  readonly task: BranchTaskCard;
  readonly detail: BranchWaveDetail;
  readonly state?: DesktopBrowserState;
  readonly waveState: BranchWaveState;
  readonly actions: BranchWaveActions;
}

export function WaveTaskCard({ task, detail, state, waveState, actions }: WaveTaskCardProps) {
  const {
    t,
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

  const isClosed = task.status === 'closed';
  const isMerged = task.status === 'merged';
  const isActive = !isClosed && !isMerged;
  const branchGroup = parseBranchNameGroup(task.branchName);
  const isVerifying =
    task.status === 'verifying' || detail.taskVerifications?.[task.id]?.status === 'running';
  const retryId = retryablePrefillTab(task);
  const hasRetryTab = Boolean(retryId && state?.tabs.some((tab) => tab.id === retryId));
  const needsLaunchPrimary =
    isActive &&
    task.executor === 'cloud-web' &&
    (hasRetryTab || !task.cloudBinding?.tabId || task.gitState?.remoteBranchExists === false);
  const navTarget = resolveCloudSessionNavigationTarget({
    tabId: task.cloudBinding?.tabId,
    sessionUrl: getEffectiveSessionUrl(task),
    openTabs: state?.tabs ?? [],
  });

  return (
    <div
      data-branch-wave-task-id={task.id}
      className={`rounded-lg border p-3 space-y-2 bg-card transition-shadow ${
        highlightedTaskId === task.id ? 'border-primary ring-2 ring-primary/30' : 'border-border'
      }`}
    >
      {/* Zone A: Header + Top-aligned primary verify/launch actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <Badge variant="secondary" className="font-mono text-2xs whitespace-nowrap shrink-0">
              {branchGroup.groupKey}
            </Badge>
            {branchGroup.taskCode ? (
              <Badge variant="outline" className="font-mono text-2xs whitespace-nowrap shrink-0">
                {branchGroup.taskCode}
              </Badge>
            ) : null}
            <span className="text-sm font-semibold text-foreground">{task.title}</span>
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
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground min-w-0">
            <span className="font-mono truncate max-w-full">{task.branchName}</span>
            <AppTooltip
              content={
                copiedBranchTaskId === task.id
                  ? t('branchWaves.branchNameCopied')
                  : t('branchWaves.copyBranchName', { branch: task.branchName })
              }
            >
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className=""
                aria-label={t('branchWaves.copyBranchName', { branch: task.branchName })}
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
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {needsLaunchPrimary ? (
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={
                Boolean(actions.queue.progress) ||
                launchCloud.isPending ||
                isGitActionPending ||
                conflicts.length > 0
              }
              onClick={() => void handleLaunchWaveCloud([task.id])}
            >
              <RotateCcw className="h-3 w-3 mr-1" aria-hidden="true" />
              {hasRetryTab
                ? t('branchWaves.slot.retryPrefill')
                : task.cloudBinding?.tabId
                  ? t('branchWaves.relaunchSingleCloud')
                  : t('branchWaves.launchSingleCloud')}
            </Button>
          ) : null}

          {isActive ? (
            <Button
              type="button"
              size="xs"
              variant={!needsLaunchPrimary && task.status !== 'verified' ? 'default' : 'outline'}
              disabled={isGitActionPending || isVerifying}
              onClick={() => {
                const targetWaveId = detail.wave.id;
                setLocalError(null);
                setActionNotice(null);
                setPendingConfirm(null);
                void startVerifyTask
                  .mutateAsync({ waveId: targetWaveId, taskId: task.id })
                  .catch((err) => {
                    setLocalError(err instanceof Error ? err.message : String(err), targetWaveId);
                  });
              }}
            >
              <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
              {isVerifying ? t('branchWaves.verifyingTask') : t('branchWaves.verifyTask')}
            </Button>
          ) : null}

          {task.status === 'needs_human_review' ? (
            <TaskReviewButton
              task={task}
              waveId={detail.wave.id}
              waveState={waveState}
              actions={actions}
            />
          ) : null}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`${t('branchWaves.taskMoreActions')} - ${task.title}`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {isActive && task.executor === 'cloud-web' && !needsLaunchPrimary ? (
                <DropdownMenuItem
                  disabled={
                    Boolean(actions.queue.progress) ||
                    launchCloud.isPending ||
                    isGitActionPending ||
                    conflicts.length > 0
                  }
                  onSelect={() => void handleLaunchWaveCloud([task.id])}
                >
                  <RotateCcw aria-hidden="true" />
                  <span>
                    {task.cloudBinding?.tabId
                      ? t('branchWaves.relaunchSingleCloud')
                      : t('branchWaves.launchSingleCloud')}
                  </span>
                </DropdownMenuItem>
              ) : null}
              {navTarget.kind !== 'none' ? (
                <DropdownMenuItem onSelect={() => void handleOpenCloudSession(task)}>
                  <ExternalLink aria-hidden="true" />
                  <span>
                    {navTarget.kind === 'select-tab'
                      ? t('cloudSessions.switchTab')
                      : t('branchWaves.openCloudSession')}
                  </span>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                onSelect={() => {
                  setTimelineTaskFilterId(task.id);
                  setViewMode('timeline');
                }}
              >
                <History aria-hidden="true" />
                <span>{t('branchWaves.timeline.filterByTask')}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {isClosed ? (
                <DropdownMenuItem
                  disabled={reopenTask.isPending || isGitActionPending}
                  onSelect={() => void handleReopenTask(detail.wave.id, task.id)}
                >
                  <RotateCcw aria-hidden="true" />
                  <span>{t('branchWaves.reopenTask')}</span>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  disabled={closeTask.isPending || isGitActionPending}
                  className="text-destructive focus:text-destructive"
                  onSelect={() => setConfirmCloseTaskId(task.id)}
                >
                  <span>{t('branchWaves.closeTask')}</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Compact status & session telemetry row */}
      <div className="flex flex-wrap items-center gap-1.5">
        <RemoteGitBadge task={task} />
        <SessionJumpBadge
          sessionUrl={getEffectiveSessionUrl(task)}
          onOpen={() => void handleOpenCloudSession(task)}
        />
        <Badge variant="outline" className="text-2xs whitespace-nowrap shrink-0">
          {task.executor === 'cloud-web'
            ? t('branchWaves.executor.cloud')
            : t('branchWaves.executor.local')}
        </Badge>
        {task.cloudBinding ? (
          <Badge variant="outline" className="text-2xs tabular-nums whitespace-nowrap shrink-0">
            {t('branchWaves.turnsBadge', {
              current: task.cloudBinding.turnCount,
              max: task.cloudBinding.maxTurns,
            })}
          </Badge>
        ) : null}
      </div>

      <TaskCardDetails task={task} />

      {/* Zone D: Live Verification, Approval, Follow-up & Close Confirmation */}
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
        onOpenFullLog={(streamId, title) => setInspectedLogStream({ streamId, title })}
        onFeedbackFailure={() =>
          void handleFeedbackFailure(detail.wave.id, task.id, task.branchName)
        }
      />

      {task.pendingApproval ? (
        <div className="rounded border border-destructive/40 bg-destructive/5 p-2.5 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-destructive">{t('branchWaves.approvalHeading')}</span>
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
                disabled={remoteApprovingTaskId === task.id || resolveApproval.isPending}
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
                variant={task.pendingApproval.riskLevel === 'low' ? 'outline' : 'default'}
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
                void handleReleaseAndResume(detail.wave.id, task.id, task.cloudBinding?.tabId)
              }
            >
              {t('branchWaves.releaseAndResume')}
            </Button>
          </div>
        </div>
      ) : null}

      {isActive &&
      task.executor === 'cloud-web' &&
      !task.cloudBinding?.submissionUnconfirmed &&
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
            onClick={() => void handleSendFollowUp(detail.wave.id, task.id, task.branchName)}
          >
            <Send className="h-3 w-3 mr-1" aria-hidden="true" />
            {sendingFollowUpTaskId === task.id
              ? t('branchWaves.sendingFollowUp')
              : t('branchWaves.sendFollowUp')}
          </Button>
        </div>
      ) : null}

      {confirmCloseTaskId === task.id ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-2.5 py-1.5"
          role="region"
          aria-label={t('branchWaves.confirmCloseTask')}
        >
          <span className="text-2xs text-muted-foreground">
            {t('branchWaves.confirmCloseHint')}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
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
        </div>
      ) : null}
    </div>
  );
}
