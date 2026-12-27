/**
 * @file 请求通用语音转文字接口。
 * @implementation 提交录音 Base64 负载至 /api/voice/transcribe，透传取消信号并校验返回文本。
 * @updated 2026-12-03T01:15:00-06:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceTranscribeResultSchema, type VoiceTranscribeRequest } from '@shared/voice';
import { api } from '@/api/client';

export function useTranscribeVoice() {
  return useMutation({
    retry: false,
    mutationFn: async ({
      input,
      signal,
    }: {
      input: VoiceTranscribeRequest;
      signal?: AbortSignal;
    }) =>
      await api('/api/voice/transcribe', {
        method: 'POST',
        body: input,
        signal,
        schema: voiceTranscribeResultSchema,
      }),
  });
}
