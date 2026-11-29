/**
 * @file 提供主会话与侧聊共用的停止按钮。
 * @implementation 按运行及队列状态展示本地化文案，以 Run ID 发出用户停止请求。
 * @updated 2026-11-30T00:32+08:00
 */
import type { Run } from '@shared/types';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';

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
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="composer-stop-button"
      data-status={stopping ? 'stopping' : run.status}
      disabled={stopping}
      onClick={() => onStop(run.id)}
    >
      <span className="composer-stop-icon-wrapper" data-icon="inline-start" aria-hidden="true">
        <svg className="composer-stop-spinner" viewBox="0 0 16 16">
          <circle className="composer-stop-track" cx="8" cy="8" r="6" />
          <circle className="composer-stop-indicator" cx="8" cy="8" r="6" />
        </svg>
        <span className="composer-stop-square" />
      </span>
      {stopping
        ? t('composer.stopping')
        : hasQueuedMessages
          ? t('composer.stopTurn')
          : t('composer.stop')}
    </Button>
  );
}
