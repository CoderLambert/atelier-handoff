/**
 * @file 通道层语音转写兼容入口，委托给通用多协议语音识别模块。
 * @implementation 转发至 server/modules/voice/transcribe.ts，保持既有调用方与测试兼容。
 * @updated 2026-12-02T23:55:00-06:00
 */
import type { Store } from '#server/store.js';
import {
  resolveVoiceSttTarget,
  transcribeAudio,
  type VoiceTranscribeInput,
  type VoiceTranscribeResult,
} from '#server/modules/voice/index.js';

export type { VoiceTranscribeInput, VoiceTranscribeResult };

export function resolveGeminiSttConfig(store: Pick<Store, 'config'>) {
  return resolveVoiceSttTarget({
    ...store.config(),
    voiceStt: { ...(store.config().voiceStt ?? { protocol: 'auto' }), protocol: 'google-gemini' },
  });
}

export async function transcribeVoiceWithGemini(
  store: Pick<Store, 'config'>,
  input: VoiceTranscribeInput,
  fetcher: typeof fetch = fetch,
): Promise<VoiceTranscribeResult> {
  return await transcribeAudio(store, input, fetcher);
}
