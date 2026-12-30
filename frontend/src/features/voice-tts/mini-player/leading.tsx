/**
 * @file 渲染语音播报迷你控制条左侧的主控槽位。
 * @implementation 按当前模式切换转圈/暂停/播放/错误图标，被拦截态使用独立的「播放」无障碍名称。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { AlertCircle, LoaderCircle, Pause, Play } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { TtsMiniBarMode } from './types';
import { AppTooltip } from '@components/ui/tooltip';

export function MiniBarLeading({
  mode,
  onPause,
  onResume,
}: {
  mode: TtsMiniBarMode;
  onPause: () => void;
  onResume: () => void;
}) {
  const { t } = useUiTranslation('chat');

  if (mode === 'loading') {
    return (
      <span className="tts-mini-bar__leading">
        <LoaderCircle className="tts-mini-bar-spinner size-4 text-primary" aria-hidden="true" />
      </span>
    );
  }

  if (mode === 'playing') {
    return (
      <span className="tts-mini-bar__leading">
        <AppTooltip content={t('voiceTts.pause')}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('voiceTts.pause')}
            onClick={onPause}
          >
            <Pause aria-hidden="true" />
          </Button>
        </AppTooltip>
      </span>
    );
  }

  if (mode === 'paused' || mode === 'blocked') {
    const label = mode === 'blocked' ? t('voiceTts.startPlayback') : t('voiceTts.play');
    return (
      <span className="tts-mini-bar__leading">
        <AppTooltip content={label}>
          <Button
            type="button"
            variant="default"
            size="icon-xs"
            aria-label={label}
            onClick={onResume}
          >
            <Play aria-hidden="true" />
          </Button>
        </AppTooltip>
      </span>
    );
  }

  return (
    <span className="tts-mini-bar__leading">
      <AlertCircle className="size-4 text-destructive" aria-hidden="true" />
    </span>
  );
}
