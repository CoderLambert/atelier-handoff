/**
 * @file 展示单分支或波次预合并的完整实时终端日志弹窗（VerificationLogDialog）。
 * @implementation 连接 useLogStream 增量缓冲区与宿主通用 LogStreamViewer(variant="full")，支持步骤筛选、仅错误过滤、搜索、复制、下载 .log 及中途停止后台任务，关闭窗口不中断后台运行。
 * @updated 2026-12-26T12:36:00+08:00
 */
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { LogStreamViewer } from '@components/log-stream';
import { useUiTranslation } from '@/i18n';
import { useLogStream } from '@/use-query/log-streams';

export interface VerificationLogDialogProps {
  readonly streamId: string | null;
  readonly fallbackTitle?: string;
  readonly onOpenChange: (open: boolean) => void;
}

export function VerificationLogDialog({
  streamId,
  fallbackTitle,
  onOpenChange,
}: VerificationLogDialogProps) {
  const { t } = useUiTranslation('browser');
  const stream = useLogStream(streamId, { enabled: Boolean(streamId) });

  if (!streamId) return null;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl h-[78vh] flex flex-col gap-3">
        <DialogHeader>
          <DialogTitle>
            {stream.meta?.title ?? fallbackTitle ?? t('branchWaves.verificationLogDialogTitle')}
          </DialogTitle>
          <DialogDescription>
            {stream.meta?.subtitle
              ? `${stream.meta.subtitle} — ${t('branchWaves.verificationLogDialogDesc')}`
              : t('branchWaves.verificationLogDialogDesc')}
          </DialogDescription>
        </DialogHeader>

        <LogStreamViewer
          variant="full"
          text={stream.text}
          status={stream.status}
          title={stream.meta?.title ?? fallbackTitle}
          steps={stream.steps}
          activeStepIndex={stream.activeStepIndex}
          truncated={stream.truncated}
          isLoading={stream.isLoading}
          error={stream.error}
          startedAt={stream.meta?.createdAt}
          finishedAt={stream.meta?.finishedAt}
          downloadUrl={stream.downloadUrl}
          onCancel={stream.status === 'running' ? stream.cancel : undefined}
          isCancelling={stream.isCancelling}
          onRetry={stream.retry}
        />

        <DialogFooter>
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            {t('branchWaves.closeLogDialog')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
