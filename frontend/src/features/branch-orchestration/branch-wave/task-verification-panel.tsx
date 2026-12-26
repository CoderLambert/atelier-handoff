/**
 * @file 分支任务卡片内嵌的实时验收进度、滚动日志预览、共性基线故障归因提示与失败回灌面板。
 * @implementation 消费服务端持久化的 TaskVerificationSnapshot 与 useLogStream，重验启动瞬间立即切换至新 streamId 消除陈旧报错红框残留；当归因提示为 likely_baseline 时突出引导转交主分支协调会话。
 * @updated 2026-12-26T15:45:00+08:00
 */
import type { BranchTaskCard, TaskVerificationSnapshot } from '@shared/branch-orchestration';
import { LogStreamViewer } from '@components/log-stream';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useLogStream } from '@/use-query/log-streams';
import { AlertTriangle, Maximize2, Send, TerminalSquare } from 'lucide-react';

export interface TaskVerificationPanelProps {
  readonly task: BranchTaskCard;
  readonly snapshot: TaskVerificationSnapshot | undefined;
  readonly isFeedbackSending: boolean;
  readonly isOpeningCoordinator?: boolean;
  readonly disableActions: boolean;
  readonly onOpenFullLog: (streamId: string, title: string) => void;
  readonly onFeedbackFailure: () => void;
  readonly onHandoffCoordinator?: (taskId: string, streamId?: string) => void;
}

export function TaskVerificationPanel({
  task,
  snapshot,
  isFeedbackSending,
  isOpeningCoordinator = false,
  disableActions,
  onOpenFullLog,
  onFeedbackFailure,
  onHandoffCoordinator,
}: TaskVerificationPanelProps) {
  const { t } = useUiTranslation('browser');
  const isActivelyStreaming =
    Boolean(snapshot?.streamId) &&
    (snapshot?.status === 'running' || snapshot?.status === 'failed');

  const stream = useLogStream(snapshot?.streamId, {
    enabled: isActivelyStreaming,
  });

  if (!snapshot) return null;

  const effectiveStatus = snapshot.status === 'running' ? stream.status : snapshot.status;
  const failedCmd = snapshot.failedCommand;
  const logTitle = `${task.branchName} — ${task.title}`;
  const isLikelyBaseline =
    effectiveStatus === 'failed' && snapshot.triage?.kind === 'likely_baseline';

  const canFeedbackToCloud =
    effectiveStatus === 'failed' &&
    (Boolean(failedCmd) || snapshot.outOfScopeFiles.length > 0) &&
    task.executor === 'cloud-web' &&
    Boolean(task.cloudBinding?.tabId) &&
    (task.cloudBinding?.turnCount ?? 0) < (task.cloudBinding?.maxTurns ?? 0);

  return (
    <div className="space-y-1.5">
      {snapshot.lockfileChanged ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="outline" className="whitespace-nowrap shrink-0">
            {t('branchWaves.lockfileChanged')}
          </Badge>
        </div>
      ) : null}

      {isLikelyBaseline ? (
        <div className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-2 space-y-1.5 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-warning">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('branchWaves.coordination.likelyBaselineTitle')}</span>
          </div>
          <p className="text-muted-foreground">
            {snapshot.triage?.reasons.join('；') ||
              t('branchWaves.coordination.likelyBaselineHint')}
          </p>
          {onHandoffCoordinator ? (
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={isOpeningCoordinator || disableActions}
              onClick={() => onHandoffCoordinator(task.id, snapshot.streamId)}
            >
              <TerminalSquare className="h-3 w-3 mr-1" aria-hidden="true" />
              {t('branchWaves.coordination.handoffBaseline')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {effectiveStatus === 'running' || effectiveStatus === 'failed' ? (
        <div className="space-y-1">
          {effectiveStatus === 'failed' && failedCmd ? (
            <div className="text-xs font-medium text-destructive">
              {t('branchWaves.verifyCommandFailed', {
                code: failedCmd.exitCode,
                command: failedCmd.command,
              })}
            </div>
          ) : null}
          <LogStreamViewer
            variant="compact"
            maxCompactLines={8}
            text={stream.text || failedCmd?.output || snapshot.error || ''}
            status={effectiveStatus}
            title={stream.meta?.title}
            steps={stream.steps}
            activeStepIndex={stream.activeStepIndex}
            truncated={stream.truncated}
            isLoading={stream.isLoading}
            error={stream.error}
            startedAt={snapshot.startedAt}
            finishedAt={snapshot.finishedAt}
            onCancel={effectiveStatus === 'running' ? stream.cancel : undefined}
            isCancelling={stream.isCancelling}
            onExpand={() => onOpenFullLog(snapshot.streamId, logTitle)}
            onRetry={stream.retry}
          />
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded border border-border-subtle bg-muted/25 px-2 py-1 text-xs">
          <span className="text-muted-foreground truncate font-mono">
            {snapshot.headCommit ? snapshot.headCommit.slice(0, 7) : task.branchName} ·{' '}
            {snapshot.commandResults.length}/{snapshot.commandResults.length}
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => onOpenFullLog(snapshot.streamId, logTitle)}
          >
            <Maximize2 className="h-3 w-3 mr-1" aria-hidden="true" />
            {t('branchWaves.viewVerificationLog')}
          </Button>
        </div>
      )}

      {canFeedbackToCloud ||
      (effectiveStatus === 'failed' && !isLikelyBaseline && onHandoffCoordinator) ? (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {canFeedbackToCloud ? (
            <Button
              type="button"
              size="xs"
              variant={isLikelyBaseline ? 'ghost' : 'outline'}
              disabled={isFeedbackSending || disableActions}
              onClick={onFeedbackFailure}
            >
              <Send className="h-3 w-3 mr-1" aria-hidden="true" />
              {isFeedbackSending
                ? t('branchWaves.sendingFeedback')
                : t('branchWaves.feedbackFailure')}
            </Button>
          ) : null}
          {!isLikelyBaseline && onHandoffCoordinator ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={isOpeningCoordinator || disableActions}
              onClick={() => onHandoffCoordinator(task.id, snapshot.streamId)}
            >
              <TerminalSquare className="h-3 w-3 mr-1" aria-hidden="true" />
              {t('branchWaves.coordination.handoffBaseline')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
