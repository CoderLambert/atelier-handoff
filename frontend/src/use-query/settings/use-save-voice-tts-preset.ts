/**
 * @file 将试听通过的角色音频保存为本地 IndexTTS 2.5 预设。
 * @implementation 提交音频 Base64 与情绪模式参数到 /api/config/voice-tts-preset-save，直接落盘为 prompt.wav 与 preset.json。
 * @updated 2026-12-15T23:45:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceTtsPresetActionResultSchema, type VoiceTtsConfig } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface VoiceTtsPresetSavePayload {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: string | null;
  name: string;
  audioBase64: string;
  emoMode?: number;
  emoText?: string;
  emoWeight?: number;
}

export function useSaveVoiceTtsPreset() {
  return useMutation({
    mutationKey: settingsKeys.saveVoiceTtsPreset,
    retry: false,
    mutationFn: (payload: VoiceTtsPresetSavePayload) =>
      api('/api/config/voice-tts-preset-save', {
        method: 'POST',
        body: payload,
        schema: voiceTtsPresetActionResultSchema,
      }),
  });
}
