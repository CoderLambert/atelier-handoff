/**
 * @file 管理音色工作台预设行的底声试听与 IndexTTS 实测播放。
 * @implementation 复用共享试听播放器与工作台 API hooks，按播放键切换停止，并将错误反馈交回列表区域展示。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useEffect, useRef } from 'react';
import type { VoiceTtsConfig } from '@shared/types';
import { useUiLanguage, useUiTranslation } from '@/i18n';
import { useTestVoiceTts } from '@/use-query/settings/use-test-voice-tts';
import { useVoiceTtsPresetAudio } from '@/use-query/settings/use-voice-tts-preset-audio';
import { errorMessage } from '@features/inspector/shared';
import { playVoicePreview, stopVoicePreview, useVoicePreviewKey } from '../voice-preview';
import type { VoiceFeedback } from '../types';

export interface UseStudioPresetAudioInput {
  studioVoiceTtsConfig: VoiceTtsConfig;
  setFeedback: (feedback: VoiceFeedback | null) => void;
}

export function useStudioPresetAudio({
  studioVoiceTtsConfig,
  setFeedback,
}: UseStudioPresetAudioInput) {
  const { t } = useUiTranslation('inspector');
  const { locale } = useUiLanguage();
  const playingKey = useVoicePreviewKey();
  const presetAudioMutation = useVoiceTtsPresetAudio();
  const testIndexTtsMutation = useTestVoiceTts();
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function playAudio(key: string, audioBase64: string, mimeType: string) {
    try {
      await playVoicePreview(key, audioBase64, mimeType || 'audio/wav');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (mountedRef.current) {
        setFeedback({
          ok: false,
          text: t('settings.voicePlaybackFailed', { message }),
        });
      }
    }
  }

  async function handleListenPresetPrompt(name: string) {
    const key = `prompt:${name}`;
    if (playingKey === key) {
      stopVoicePreview();
      return;
    }
    setFeedback(null);
    try {
      const res = await presetAudioMutation.mutateAsync({
        voiceTts: studioVoiceTtsConfig,
        name,
      });
      if (!mountedRef.current) return;
      if (!res.ok || !res.audioBase64) {
        setFeedback({
          ok: false,
          text: res.message || t('settings.voiceStudioPresetAudioFailed'),
        });
        return;
      }
      void playAudio(key, res.audioBase64, res.mimeType || 'audio/wav');
    } catch (err) {
      if (mountedRef.current) {
        setFeedback({ ok: false, text: errorMessage(err) });
      }
    }
  }

  async function handleTestPresetWithIndexTts(name: string) {
    const key = `indextts:${name}`;
    if (playingKey === key) {
      stopVoicePreview();
      return;
    }
    setFeedback(null);
    try {
      const res = await testIndexTtsMutation.mutateAsync({
        voiceTts: { ...studioVoiceTtsConfig, model: 'indextts-2.5', voice: name },
        locale,
      });
      if (!mountedRef.current) return;
      if (!res.ok || !res.audioBase64) {
        setFeedback({
          ok: false,
          text: res.message || t('settings.voiceStudioIndexTtsTestFailed'),
        });
        return;
      }
      setFeedback({
        ok: true,
        text: t('settings.voiceStudioIndexTtsTestOk', { name, ms: res.latencyMs }),
      });
      void playAudio(key, res.audioBase64, res.mimeType || 'audio/mpeg');
    } catch (err) {
      if (mountedRef.current) {
        setFeedback({ ok: false, text: errorMessage(err) });
      }
    }
  }

  return {
    playingKey,
    audioBusy: presetAudioMutation.isPending,
    testBusy: testIndexTtsMutation.isPending,
    onListenPrompt: (name: string) => void handleListenPresetPrompt(name),
    onTestIndexTts: (name: string) => void handleTestPresetWithIndexTts(name),
  };
}
