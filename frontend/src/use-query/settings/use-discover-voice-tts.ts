/**
 * @file 探测 OpenAI 兼容语音播报（TTS）服务的可用模型与音色列表。
 * @implementation 通过独立 mutation 提交当前表单草稿（不持久化），返回服务端拉取的模型和音色清单或错误提示。
 * @updated 2026-12-15T23:25:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceTtsDiscoveryResultSchema, type VoiceTtsConfig } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface VoiceTtsDiscoverPayload {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: string | null;
}

export function useDiscoverVoiceTts() {
  return useMutation({
    mutationKey: settingsKeys.discoverVoiceTts,
    retry: false,
    mutationFn: (payload: VoiceTtsDiscoverPayload) =>
      api('/api/config/voice-tts-discover', {
        method: 'POST',
        body: payload,
        schema: voiceTtsDiscoveryResultSchema,
      }),
  });
}
