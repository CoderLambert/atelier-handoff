/**
 * @file 请求通用语音播报合成接口并返回二进制音频 Blob。
 * @implementation 封装 POST /api/voice/synthesize 调用并透传 AbortSignal，供全局播放器与预取队列以及 React hook 复用。
 * @updated 2026-12-15T12:25:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import type { VoiceTtsSynthesizeRequest } from '@shared/voice';
import { apiAudio } from '@/api/client';

export interface SynthesizeVoiceAudioParams {
  input: VoiceTtsSynthesizeRequest;
  signal?: AbortSignal;
}

export interface SynthesizeVoiceAudioResult {
  blob: Blob;
  contentType: string;
}

export function synthesizeVoiceAudio({
  input,
  signal,
}: SynthesizeVoiceAudioParams): Promise<SynthesizeVoiceAudioResult> {
  return apiAudio('/api/voice/synthesize', {
    body: input,
    signal,
  });
}

export function useSynthesizeVoice() {
  return useMutation({
    retry: false,
    mutationFn: synthesizeVoiceAudio,
  });
}
