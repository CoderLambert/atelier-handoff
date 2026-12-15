/**
 * @file 读取已保存 IndexTTS 角色预设的参考底声（prompt.wav）用于页面内试听。
 * @implementation 通过 POST /api/config/voice-tts-preset-audio 拉取 Base64 WAV 音频。
 * @updated 2026-12-15T23:45:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceTtsPresetAudioResultSchema, type VoiceTtsConfig } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface VoiceTtsPresetAudioPayload {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: string | null;
  name: string;
}

export function useVoiceTtsPresetAudio() {
  return useMutation({
    mutationKey: settingsKeys.presetAudioVoiceTts,
    retry: false,
    mutationFn: (payload: VoiceTtsPresetAudioPayload) =>
      api('/api/config/voice-tts-preset-audio', {
        method: 'POST',
        body: payload,
        schema: voiceTtsPresetAudioResultSchema,
      }),
  });
}
