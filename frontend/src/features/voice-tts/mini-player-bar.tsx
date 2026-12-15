/**
 * @file 提供聊天输入区上方的轻量语音播报迷你控制条。
 * @implementation 组合迷你控制条子组件与播放器状态，管理读屏播报节奏、错误重试后的焦点恢复，并避免段号重复与取消时误报结束。
 * @updated 2026-12-16T01:15:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { useUiTranslation } from '@/i18n';
import { MiniBarControls } from './mini-player/controls';
import { MiniBarCopy } from './mini-player/copy';
import { MiniBarLeading } from './mini-player/leading';
import { TtsProgressTrack } from './mini-player/progress-track';
import { resolveMiniBarMode, type TtsMiniBarMode } from './mini-player/types';
import { getTtsErrorDescriptor, classifyTtsError } from './tts-error';
import { useVoiceTtsState, voiceTtsPlayer } from './tts-player';
import './voice-tts.css';

export type { TtsMiniBarMode } from './mini-player/types';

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
  const barRef = useRef<HTMLDivElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const retriedRef = useRef(false);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { mode, messageId: state.messageId };

    if (mode === prev.mode && state.messageId === prev.messageId) return;

    if (mode === 'idle') {
      // Only a playback that actually started (or paused/blocked) ends with "ended";
      // cancelling synthesis or dismissing a blocked/error bar stays silent.
      if (prev.mode === 'playing' || prev.mode === 'paused') {
        setLiveStatus(t('voiceTts.announceEnded'));
      } else if (prev.mode !== 'idle' && prev.mode !== 'error') {
        setLiveStatus('');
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

  useEffect(() => {
    if (mode === 'playing' || mode === 'idle') {
      retriedRef.current = false;
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== 'error' || !retriedRef.current) return;
    retriedRef.current = false;
    if (retryButtonRef.current) {
      retryButtonRef.current.focus();
    } else {
      barRef.current?.focus();
    }
  }, [mode]);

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
            ref={barRef}
            tabIndex={-1}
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
              retryButtonRef={retryButtonRef}
              onSelectSpeed={(nextSpeed) => voiceTtsPlayer.setSpeed(nextSpeed)}
              onRetry={() => {
                retriedRef.current = true;
                void voiceTtsPlayer.retry();
              }}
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
