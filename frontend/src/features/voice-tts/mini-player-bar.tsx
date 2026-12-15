/**
 * @file 提供聊天输入区上方的轻量语音播报迷你控制条。
 * @implementation 展示当前朗读消息摘要、加载/播放/暂停状态、分段进度、倍速循环切换、停止按钮及自动播放受限轻提示。
 * @updated 2026-12-15T13:10:00+08:00
 */
import { LoaderCircle, Pause, Play, Square, Volume2, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useVoiceTtsState, voiceTtsPlayer } from './tts-player';
import './voice-tts.css';

function formatSpeedLabel(speed: number): string {
  return `${speed.toFixed(2).replace(/\.00$/, '').replace(/0$/, '')}x`;
}

export function TtsMiniPlayerBar() {
  const { t } = useUiTranslation('chat');
  const state = useVoiceTtsState();

  if (state.status === 'idle') return null;

  const isLoading = state.status === 'loading';
  const isPlaying = state.status === 'playing';
  const isPaused = state.status === 'paused';
  const isError = state.status === 'error';
  const currentChunk = Math.min(state.currentChunkIndex + 1, Math.max(1, state.totalChunks));

  return (
    <div
      className="tts-mini-bar"
      role="region"
      aria-label={t('voiceTts.miniBarLabel')}
      data-status={state.status}
    >
      <div className="tts-mini-bar-main">
        {isLoading ? (
          <LoaderCircle
            className="tts-mini-bar-spinner size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
        ) : isPlaying ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('voiceTts.pause')}
            title={t('voiceTts.pause')}
            onClick={() => voiceTtsPlayer.pause()}
          >
            <Pause aria-hidden="true" />
          </Button>
        ) : isPaused ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('voiceTts.play')}
            title={t('voiceTts.play')}
            onClick={() => void voiceTtsPlayer.resume()}
          >
            <Play aria-hidden="true" />
          </Button>
        ) : (
          <Volume2 className="size-4 shrink-0 text-destructive" aria-hidden="true" />
        )}

        <div className="tts-mini-bar-copy">
          {isError ? (
            <p className="tts-mini-bar-error" role="alert">
              {state.error || t('voiceTts.playbackFailed')}
            </p>
          ) : state.autoPlayBlocked ? (
            <p className="tts-mini-bar-notice" role="status">
              {t('voiceTts.autoPlayBlocked')}
            </p>
          ) : isLoading ? (
            <p className="tts-mini-bar-excerpt" role="status">
              {t('voiceTts.loadingChunk', { current: currentChunk, total: state.totalChunks })}
            </p>
          ) : (
            <p className="tts-mini-bar-excerpt" title={state.excerpt}>
              {state.excerpt}
            </p>
          )}
        </div>
      </div>

      <div className="tts-mini-bar-controls">
        {state.totalChunks > 1 && !isError ? (
          <span className="tts-mini-bar-progress tabular-nums">
            {t('voiceTts.chunkProgress', { current: currentChunk, total: state.totalChunks })}
          </span>
        ) : null}

        {!isError ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="tts-mini-bar-speed tabular-nums"
            aria-label={t('voiceTts.speed')}
            title={t('voiceTts.speed')}
            onClick={() => voiceTtsPlayer.cycleSpeed()}
          >
            {formatSpeedLabel(state.speed)}
          </Button>
        ) : null}

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('voiceTts.stop')}
          title={t('voiceTts.stop')}
          onClick={() => voiceTtsPlayer.stop()}
        >
          {isError ? <X aria-hidden="true" /> : <Square className="size-3.5" aria-hidden="true" />}
        </Button>
      </div>
    </div>
  );
}
