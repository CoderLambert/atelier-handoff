/**
 * @file 渲染语音播报迷你控制条右侧的进度数字、倍速菜单与恢复动作。
 * @implementation 合成中不显示段号且只给取消按钮；错误态按可重试/配置相关元数据组合操作；播放/暂停态提供倍速菜单与停止。
 * @updated 2026-12-16T01:15:00+08:00
 */
import type { Ref } from 'react';
import { RotateCcw, Settings, Square, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { TtsErrorDescriptor } from '../tts-error';
import { TtsSpeedMenu } from '../tts-speed-menu';
import type { TtsMiniBarMode } from './types';

export function MiniBarControls({
  mode,
  currentChunk,
  totalChunks,
  speed,
  canRetry,
  errorDescriptor,
  retryButtonRef,
  onSelectSpeed,
  onRetry,
  onStop,
  onOpenVoiceSettings,
}: {
  mode: TtsMiniBarMode;
  currentChunk: number;
  totalChunks: number;
  speed: number;
  canRetry: boolean;
  errorDescriptor: TtsErrorDescriptor | null;
  retryButtonRef?: Ref<HTMLButtonElement>;
  onSelectSpeed: (nextSpeed: number) => void;
  onRetry: () => void;
  onStop: () => void;
  onOpenVoiceSettings?: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const showChunkCount = totalChunks > 1 && mode !== 'error' && mode !== 'loading';

  if (mode === 'loading') {
    return (
      <div className="tts-mini-bar__controls">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={t('voiceTts.cancelSynthesis')}
          title={t('voiceTts.cancelSynthesis')}
          onClick={onStop}
        >
          <X data-icon="inline-start" aria-hidden="true" />
          {t('voiceTts.cancelSynthesis')}
        </Button>
      </div>
    );
  }

  if (mode === 'error') {
    const showSettings = Boolean(errorDescriptor?.configRelated && onOpenVoiceSettings);
    const showRetry = canRetry && (errorDescriptor?.retryable ?? true);
    return (
      <div className="tts-mini-bar__controls">
        {showSettings ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={onOpenVoiceSettings}
            title={t('voiceTts.openSettings')}
          >
            <Settings data-icon="inline-start" aria-hidden="true" />
            {t('voiceTts.openSettings')}
          </Button>
        ) : null}
        {showRetry ? (
          <Button
            ref={retryButtonRef}
            type="button"
            variant={showSettings ? 'ghost' : 'outline'}
            size="xs"
            onClick={onRetry}
            title={t('voiceTts.retry')}
          >
            <RotateCcw data-icon="inline-start" aria-hidden="true" />
            {t('voiceTts.retry')}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t('voiceTts.dismiss')}
          title={t('voiceTts.dismiss')}
          onClick={onStop}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    );
  }

  if (mode === 'blocked') {
    return (
      <div className="tts-mini-bar__controls">
        {showChunkCount ? (
          <span className="tts-mini-bar__chunk-count tabular-nums">
            {t('voiceTts.chunkProgress', { current: currentChunk, total: totalChunks })}
          </span>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={t('voiceTts.stop')}
          title={t('voiceTts.stop')}
          onClick={onStop}
        >
          <Square data-icon="inline-start" aria-hidden="true" />
          {t('voiceTts.stop')}
        </Button>
      </div>
    );
  }

  return (
    <div className="tts-mini-bar__controls">
      {showChunkCount ? (
        <span className="tts-mini-bar__chunk-count tabular-nums">
          {t('voiceTts.chunkProgress', { current: currentChunk, total: totalChunks })}
        </span>
      ) : null}
      <TtsSpeedMenu speed={speed} onSelectSpeed={onSelectSpeed} />
      <Button
        type="button"
        variant="ghost"
        size="xs"
        aria-label={t('voiceTts.stop')}
        title={t('voiceTts.stop')}
        onClick={onStop}
      >
        <Square data-icon="inline-start" aria-hidden="true" />
        {t('voiceTts.stop')}
      </Button>
    </div>
  );
}
