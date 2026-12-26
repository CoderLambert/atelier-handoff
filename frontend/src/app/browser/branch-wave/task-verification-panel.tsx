/**
 * @file 分支任务卡片内嵌的实时验收进度、滚动日志预览与失败回灌面板。
 * @implementation 消费服务端持久化的 TaskVerificationSnapshot 与 useLogStream，重验启动瞬间立即切换至新 streamId 消除陈旧报错红框残留，支持一键展开完整终端日志或中途停止验收。
 * @updated 2026-12-26T12:36:00+08:00
 */
import type { BranchTaskCard, TaskVerificationSnapshot } from '@shared/branch-orchestration';
import { LogStreamViewer } from '@components/log-stream';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useLogStream } from '@/use-query/log-streams';
import { Maximize2, Send } from 'lucide-react';

export interface TaskVerificationPanelProps {
  readonly task: BranchTaskCard;
  readonly snapshot: TaskVerificationSnapshot | undefined;
  readonly isFeedbackSending: boolean;
  readonly disableActions: boolean;
  readonly onOpenFullLog: (streamId: string, title: string) => void;
  readonly onFeedbackFailure: () => void;
}

export function TaskVerificationPanel({
  task,
  snapshot,
  isFeedbackSending,
  disableActions,
  onOpenFullLog,
  onFeedbackFailure,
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

      {canFeedbackToCloud ? (
        <div className="pt-0.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isFeedbackSending || disableActions}
            onClick={onFeedbackFailure}
          >
            <Send className="h-3 w-3 mr-1" aria-hidden="true" />
            {isFeedbackSending
              ? t('branchWaves.sendingFeedback')
              : t('branchWaves.feedbackFailure')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
