/**
 * @file 触发语音识别（STT）连通性与延迟探测。
 * @implementation 通过独立 mutation 提交当前表单草稿（不持久化），返回命中协议、模型与延迟。
 * @updated 2026-12-02T23:56:00-06:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceSttTestResultSchema, type VoiceSttConfig } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface VoiceSttTestPayload {
  voiceStt?: VoiceSttConfig;
  voiceSttSecret?: string | null;
}

export function useTestVoiceStt() {
  return useMutation({
    mutationKey: settingsKeys.testVoiceStt,
    retry: false,
    mutationFn: (payload: VoiceSttTestPayload) =>
      api('/api/config/voice-stt-test', {
        method: 'POST',
        body: payload,
        schema: voiceSttTestResultSchema,
      }),
  });
}
