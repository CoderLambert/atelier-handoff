/**
 * @file 提供主会话与侧聊共用的停止按钮。
 * @implementation 按运行及队列状态设置标签与工具提示，以 Run ID 发出用户停止请求。
 * @updated 2027-01-01T02:14:35+08:00
 */
import type { Run } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export function ComposerStopButton({
  run,
  stopping,
  hasQueuedMessages,
  onStop,
}: {
  run: Run;
  stopping?: boolean;
  hasQueuedMessages?: boolean;
  onStop: (runId: string) => void;
}) {
  const { t } = useUiTranslation('chat');
  const label = stopping
    ? t('composer.stopping')
    : hasQueuedMessages
      ? t('composer.stopTurn')
      : t('composer.stop');
  return (
    <AppTooltip content={label} side="top">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="composer-stop-button"
        data-status={stopping ? 'stopping' : run.status}
        disabled={stopping}
        aria-label={label}
        onClick={() => onStop(run.id)}
      >
        <span className="composer-stop-icon-wrapper" data-icon="inline-start" aria-hidden="true">
          <svg className="composer-stop-spinner" viewBox="0 0 16 16">
            <circle className="composer-stop-track" cx="8" cy="8" r="6" />
            <circle className="composer-stop-indicator" cx="8" cy="8" r="6" />
          </svg>
          <span className="composer-stop-square" />
        </span>
        <span className="composer-stop-label" aria-hidden="true">
          {label}
        </span>
      </Button>
    </AppTooltip>
  );
}
