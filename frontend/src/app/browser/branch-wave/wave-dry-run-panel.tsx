/**
 * @file 波次级多分支 Dry-Run 预合并与集成测试实时进度面板。
 * @implementation 展示预合并冲突矩阵与集成命令的实时滚动日志，支持中途停止与一键打开完整终端日志窗口。
 * @updated 2026-12-26T12:36:00+08:00
 */
import type { WaveDryRunSnapshot } from '@shared/branch-orchestration';
import { LogStreamViewer } from '@components/log-stream';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useLogStream } from '@/use-query/log-streams';
import { AlertTriangle, CheckCircle2, Maximize2 } from 'lucide-react';

export interface WaveDryRunPanelProps {
  readonly snapshot: WaveDryRunSnapshot | null | undefined;
  readonly onOpenFullLog: (streamId: string, title: string) => void;
}

export function WaveDryRunPanel({ snapshot, onOpenFullLog }: WaveDryRunPanelProps) {
  const { t } = useUiTranslation('browser');
  const shouldStream =
    Boolean(snapshot?.streamId) &&
    (snapshot?.status === 'running' || snapshot?.status === 'failed');
  const stream = useLogStream(snapshot?.streamId, { enabled: shouldStream });

  if (!snapshot) return null;

  const effectiveStatus = snapshot.status === 'running' ? stream.status : snapshot.status;
  const logTitle = t('branchWaves.dryRunLogTitle', { branch: snapshot.parentBranch });

  if (effectiveStatus === 'running') {
    return (
      <LogStreamViewer
        variant="compact"
        maxCompactLines={8}
        text={stream.text}
        status="running"
        title={stream.meta?.title ?? logTitle}
        steps={stream.steps}
        activeStepIndex={stream.activeStepIndex}
        truncated={stream.truncated}
        isLoading={stream.isLoading}
        error={stream.error}
        startedAt={snapshot.startedAt}
        onCancel={stream.cancel}
        isCancelling={stream.isCancelling}
        onExpand={() => onOpenFullLog(snapshot.streamId, logTitle)}
        onRetry={stream.retry}
      />
    );
  }

  const isOk = snapshot.ok === true && effectiveStatus === 'succeeded';
  const conflictedEntries = snapshot.entries.filter((entry) => !entry.ok);

  return (
    <div className="rounded-md border border-border p-2.5 text-xs space-y-1.5 bg-muted/15">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isOk ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
          )}
          <span className={isOk ? 'text-foreground' : 'text-destructive'}>
            {isOk
              ? t('branchWaves.dryRunOk', {
                  count: snapshot.entries.length,
                  branch: snapshot.parentBranch,
                })
              : snapshot.error
                ? snapshot.error
                : t('branchWaves.dryRunConflict', {
                    branch: snapshot.parentBranch,
                  })}
          </span>
        </div>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => onOpenFullLog(snapshot.streamId, logTitle)}
        >
          <Maximize2 className="h-3 w-3 mr-1" aria-hidden="true" />
          {t('branchWaves.viewVerificationLog')}
        </Button>
      </div>

      {conflictedEntries.length > 0 ? (
        <ul className="space-y-1 pl-5 list-disc font-mono text-foreground">
          {conflictedEntries.map((entry) => (
            <li key={entry.taskId}>
              {entry.branchName}: {entry.conflictedFiles.join(', ') || entry.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
