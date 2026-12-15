/**
 * @file 提供聊天输入区上方的轻量语音播报迷你控制条。
 * @implementation 按播放状态分派主控、状态标签与摘录、右侧动作及底部 2px 进度轨道，避免段号重复与读屏噪声，并在错误态提供归类文案、重试与设置入口。
 * @updated 2026-12-16T00:40:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Square,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import {
  TTS_ERROR_MESSAGE_KEY,
  classifyTtsError,
  getTtsErrorDescriptor,
  type TtsErrorDescriptor,
} from './tts-error';
import { useVoiceTtsState, voiceTtsPlayer } from './tts-player';
import { TtsSpeedMenu } from './tts-speed-menu';
import type { TtsPlaybackState } from './types';
import './voice-tts.css';

export type TtsMiniBarMode = 'loading' | 'playing' | 'paused' | 'blocked' | 'error';

function resolveMiniBarMode(state: TtsPlaybackState): TtsMiniBarMode | 'idle' {
  if (state.status === 'idle') return 'idle';
  if (state.status === 'paused' && state.autoPlayBlocked) return 'blocked';
  return state.status;
}

function MiniBarLeading({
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
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t('voiceTts.pause')}
          title={t('voiceTts.pause')}
          onClick={onPause}
        >
          <Pause aria-hidden="true" />
        </Button>
      </span>
    );
  }

  if (mode === 'paused' || mode === 'blocked') {
    return (
      <span className="tts-mini-bar__leading">
        <Button
          type="button"
          variant="default"
          size="icon-xs"
          aria-label={t('voiceTts.play')}
          title={t('voiceTts.play')}
          onClick={onResume}
        >
          <Play aria-hidden="true" />
        </Button>
      </span>
    );
  }

  return (
    <span className="tts-mini-bar__leading">
      <AlertCircle className="size-4 text-destructive" aria-hidden="true" />
    </span>
  );
}

function MiniBarCopy({
  mode,
  excerpt,
  errorDescriptor,
  errorDetail,
}: {
  mode: TtsMiniBarMode;
  excerpt: string;
  errorDescriptor: TtsErrorDescriptor | null;
  errorDetail: string | null;
}) {
  const { t } = useUiTranslation('chat');

  if (mode === 'error') {
    const reasonKey = errorDescriptor
      ? TTS_ERROR_MESSAGE_KEY[errorDescriptor.code]
      : TTS_ERROR_MESSAGE_KEY.unknown;
    return (
      <div className="tts-mini-bar__copy" data-mode="error">
        <p className="tts-mini-bar__error" role="alert" title={errorDetail ?? undefined}>
          <span className="tts-mini-bar__status" data-tone="error">
            {t('voiceTts.statusError')}
          </span>
          <span className="tts-mini-bar__error-reason">{t(reasonKey)}</span>
        </p>
      </div>
    );
  }

  if (mode === 'blocked') {
    const blockedText = t('voiceTts.autoPlayBlocked');
    return (
      <div className="tts-mini-bar__copy" data-mode="blocked">
        <span className="tts-mini-bar__status" data-tone="blocked">
          {t('voiceTts.statusBlocked')}
        </span>
        <p className="tts-mini-bar__notice" title={blockedText}>
          {blockedText}
        </p>
      </div>
    );
  }

  if (mode === 'loading') {
    return (
      <div className="tts-mini-bar__copy" data-mode="loading">
        <span className="tts-mini-bar__status" data-tone="loading">
          {t('voiceTts.loadingChunk')}
        </span>
        {excerpt ? (
          <p className="tts-mini-bar__excerpt" title={excerpt}>
            {excerpt}
          </p>
        ) : null}
      </div>
    );
  }

  if (mode === 'paused') {
    return (
      <div className="tts-mini-bar__copy" data-mode="paused">
        <span className="tts-mini-bar__status" data-tone="paused">
          {t('voiceTts.statusPaused')}
        </span>
        {excerpt ? (
          <p className="tts-mini-bar__excerpt" title={excerpt}>
            {excerpt}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="tts-mini-bar__copy" data-mode="playing">
      <span className="tts-mini-bar__status tts-mini-bar__status--narrow-only" data-tone="playing">
        {t('voiceTts.statusPlaying')}
      </span>
      <p className="tts-mini-bar__excerpt" title={excerpt}>
        {excerpt}
      </p>
    </div>
  );
}

function MiniBarControls({
  mode,
  currentChunk,
  totalChunks,
  speed,
  canRetry,
  errorDescriptor,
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
  onSelectSpeed: (nextSpeed: number) => void;
  onRetry: () => void;
  onStop: () => void;
  onOpenVoiceSettings?: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const showChunkCount = totalChunks > 1 && mode !== 'error';

  if (mode === 'loading') {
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
    const showRetry = canRetry;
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

function TtsProgressTrack({
  mode,
  currentChunkIndex,
  totalChunks,
}: {
  mode: TtsMiniBarMode;
  currentChunkIndex: number;
  totalChunks: number;
}) {
  const { t } = useUiTranslation('chat');
  const total = Math.max(1, totalChunks);
  const clampedIndex = Math.min(Math.max(0, currentChunkIndex), total - 1);
  const currentChunk = clampedIndex + 1;
  const completedPct = (clampedIndex / total) * 100;
  const activePct = (1 / total) * 100;
  const valueText =
    total > 1
      ? t('voiceTts.progressChunkValueText', { current: currentChunk, total })
      : mode === 'loading'
        ? t('voiceTts.loadingChunk')
        : mode === 'paused'
          ? t('voiceTts.statusPaused')
          : mode === 'blocked'
            ? t('voiceTts.statusBlocked')
            : mode === 'error'
              ? t('voiceTts.statusError')
              : t('voiceTts.statusPlaying');

  return (
    <div
      className="tts-mini-bar__progress"
      role="progressbar"
      aria-label={t('voiceTts.progressLabel')}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={currentChunk}
      aria-valuetext={valueText}
      data-status={mode}
    >
      <span
        className="tts-mini-bar__progress-played"
        style={{ width: `${completedPct}%` }}
        aria-hidden="true"
      />
      <span
        className="tts-mini-bar__progress-active"
        style={{ insetInlineStart: `${completedPct}%`, width: `${activePct}%` }}
        aria-hidden="true"
      />
    </div>
  );
}

export function TtsMiniPlayerBar({
  onOpenVoiceSettings,
}: {
  onOpenVoiceSettings?: () => void;
} = {}) {
  const { t } = useUiTranslation('chat');
  const state = useVoiceTtsState();
  const mode = resolveMiniBarMode(state);
  const [liveStatus, setLiveStatus] = useState('');
  const prevRef = useRef<{ mode: TtsMiniBarMode | 'idle'; messageId: string | null }>({
    mode: 'idle',
    messageId: null,
  });

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { mode, messageId: state.messageId };

    if (mode === prev.mode && state.messageId === prev.messageId) return;

    if (mode === 'idle') {
      if (prev.mode !== 'idle' && prev.mode !== 'error') {
        setLiveStatus(t('voiceTts.announceEnded'));
      }
      return;
    }

    if (mode === 'error') {
      // Errors are announced directly by the visible role="alert" node.
      setLiveStatus('');
      return;
    }

    if (mode === 'blocked') {
      setLiveStatus(t('voiceTts.autoPlayBlocked'));
      return;
    }

    if (mode === 'paused') {
      setLiveStatus(t('voiceTts.announcePaused'));
      return;
    }

    // Loading or playing: only announce when starting a new message or resuming from pause/blocked,
    // never on intermediate chunk-to-chunk loading transitions.
    if (prev.messageId !== state.messageId || prev.mode === 'idle' || prev.mode === 'error') {
      setLiveStatus(t('voiceTts.announceStarted'));
    } else if (mode === 'playing' && (prev.mode === 'paused' || prev.mode === 'blocked')) {
      setLiveStatus(t('voiceTts.announceResumed'));
    }
  }, [mode, state.messageId, t]);

  const errorDescriptor =
    mode === 'error'
      ? state.errorCode
        ? getTtsErrorDescriptor(state.errorCode)
        : classifyTtsError(state.error)
      : null;

  const currentChunk = Math.min(state.currentChunkIndex + 1, Math.max(1, state.totalChunks));

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </span>
      {mode !== 'idle' ? (
        <div className="tts-mini-bar-shell">
          <div
            className="tts-mini-bar"
            role="region"
            aria-label={t('voiceTts.miniBarLabel')}
            data-status={mode}
          >
            <div className="tts-mini-bar__main">
              <MiniBarLeading
                mode={mode}
                onPause={() => voiceTtsPlayer.pause()}
                onResume={() => void voiceTtsPlayer.resume()}
              />
              <MiniBarCopy
                mode={mode}
                excerpt={state.excerpt}
                errorDescriptor={errorDescriptor}
                errorDetail={state.error}
              />
            </div>

            <MiniBarControls
              mode={mode}
              currentChunk={currentChunk}
              totalChunks={state.totalChunks}
              speed={state.speed}
              canRetry={state.canRetry}
              errorDescriptor={errorDescriptor}
              onSelectSpeed={(nextSpeed) => voiceTtsPlayer.setSpeed(nextSpeed)}
              onRetry={() => void voiceTtsPlayer.retry()}
              onStop={() => voiceTtsPlayer.stop()}
              onOpenVoiceSettings={onOpenVoiceSettings}
            />

            <TtsProgressTrack
              mode={mode}
              currentChunkIndex={state.currentChunkIndex}
              totalChunks={state.totalChunks}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
