/**
 * @file 触发语音播报（TTS）试听合成测试。
 * @implementation 通过独立 mutation 提交当前表单草稿（不持久化），返回首响耗时、试听音频 Base64 或结构化错误。
 * @updated 2026-12-15T12:25:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceTtsTestResultSchema, type VoiceTtsConfig } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface VoiceTtsTestPayload {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: string | null;
  sampleText?: string;
  locale?: string;
}

export function useTestVoiceTts() {
  return useMutation({
    mutationKey: settingsKeys.testVoiceTts,
    retry: false,
    mutationFn: (payload: VoiceTtsTestPayload) =>
      api('/api/config/voice-tts-test', {
        method: 'POST',
        body: payload,
        schema: voiceTtsTestResultSchema,
      }),
  });
}
