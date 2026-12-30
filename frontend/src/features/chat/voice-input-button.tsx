/**
 * @file 提供聊天输入框的麦克风语音录入按钮与转写状态反馈。
 * @implementation 点击开始/停止录音，支持取消录音或中断转写；转写完成后回调插入输入框正文。
 * @updated 2026-12-15T13:20:00+08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { stopVoiceTtsPlayback } from '@features/voice-tts';
import { useTranscribeVoice } from '@/use-query/voice/use-transcribe-voice';
import {
  isVoiceRecordingSupported,
  startVoiceRecording,
  type ActiveVoiceRecording,
} from './voice-recorder';
import { AppTooltip } from '@components/ui/tooltip';

const MAX_RECORDING_SECONDS = 120;

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function VoiceInputButton({
  disabled,
  onTranscript,
  onError,
}: {
  disabled: boolean;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
}) {
  const { t } = useUiTranslation('chat');
  const transcribe = useTranscribeVoice();
  const [phase, setPhase] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const recordingRef = useRef<ActiveVoiceRecording | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const supported = isVoiceRecordingSupported();

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const finishAndTranscribe = useCallback(async () => {
    const active = recordingRef.current;
    if (!active) return;
    recordingRef.current = null;
    clearTimer();
    setPhase('transcribing');

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const payload = await active.stop();
      if (controller.signal.aborted) return;
      const result = await transcribe.mutateAsync({
        input: {
          audioBase64: payload.audioBase64,
          mimeType: payload.mimeType,
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const text = result.text.trim();
      if (!text) {
        onError(t('voice.emptyResult'));
      } else {
        onTranscript(text);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof Error && cause.message === 'VOICE_EMPTY_RECORDING') {
        onError(t('voice.emptyRecording'));
      } else if (cause instanceof Error && cause.message) {
        onError(cause.message);
      } else {
        onError(t('voice.transcribeFailed'));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setPhase('idle');
      setElapsedSeconds(0);
    }
  }, [clearTimer, onError, onTranscript, t, transcribe]);

  const cancelAll = useCallback(() => {
    clearTimer();
    recordingRef.current?.cancel();
    recordingRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('idle');
    setElapsedSeconds(0);
  }, [clearTimer]);

  useEffect(() => cancelAll, [cancelAll]);

  useEffect(() => {
    if (phase === 'recording' && elapsedSeconds >= MAX_RECORDING_SECONDS) {
      void finishAndTranscribe();
    }
  }, [elapsedSeconds, finishAndTranscribe, phase]);

  async function handleStart() {
    if (disabled || phase !== 'idle') return;
    stopVoiceTtsPlayback();
    onError('');
    try {
      const active = await startVoiceRecording();
      recordingRef.current = active;
      setElapsedSeconds(0);
      setPhase('recording');
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        onError(t('voice.permissionDenied'));
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        onError(t('voice.deviceNotFound'));
      } else if (cause instanceof Error && cause.message === 'VOICE_UNSUPPORTED') {
        onError(t('voice.unsupported'));
      } else {
        onError(t('voice.startFailed'));
      }
    }
  }

  if (!supported) return null;

  if (phase === 'recording') {
    return (
      <div className="composer-voice-active" role="status" aria-live="polite">
        <AppTooltip content={t('voice.stopAndTranscribe')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="composer-voice-stop-pill"
            aria-label={t('voice.stopAndTranscribe')}

            onClick={() => void finishAndTranscribe()}
          >
            <Square className="size-3 fill-current" aria-hidden="true" />
            <span className="tabular-nums">{formatDuration(elapsedSeconds)}</span>
          </Button>
        </AppTooltip>
        <AppTooltip content={t('voice.cancel')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="composer-action-btn"
            aria-label={t('voice.cancel')}

            onClick={cancelAll}
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
    );
  }

  if (phase === 'transcribing') {
    return (
      <div className="composer-voice-active" role="status" aria-live="polite">
        <span className="composer-voice-transcribing">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          <span>{t('voice.transcribing')}</span>
        </span>
        <AppTooltip content={t('voice.cancel')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="composer-action-btn"
            aria-label={t('voice.cancel')}

            onClick={cancelAll}
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
    );
  }

  return (
    <AppTooltip content={t('voice.start')} side="top">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="composer-voice-button shrink-0"
        aria-label={t('voice.start')}

        disabled={disabled}
        onClick={() => void handleStart()}
      >
        <Mic className="size-[16px]" aria-hidden="true" />
      </Button>
    </AppTooltip>
  );
}
