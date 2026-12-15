/**
 * @file 删除指定的本地 IndexTTS 角色预设。
 * @implementation 通过 POST /api/config/voice-tts-preset-delete 请求本地网关移除预设目录。
 * @updated 2026-12-15T23:45:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceTtsPresetActionResultSchema, type VoiceTtsConfig } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface VoiceTtsPresetDeletePayload {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: string | null;
  name: string;
}

export function useDeleteVoiceTtsPreset() {
  return useMutation({
    mutationKey: settingsKeys.deleteVoiceTtsPreset,
    retry: false,
    mutationFn: (payload: VoiceTtsPresetDeletePayload) =>
      api('/api/config/voice-tts-preset-delete', {
        method: 'POST',
        body: payload,
        schema: voiceTtsPresetActionResultSchema,
      }),
  });
}
