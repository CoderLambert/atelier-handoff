/**
 * @file 定义通用语音转文字（STT）与语音播报（TTS）接口的请求、响应及文本处理契约。
 * @implementation 供桌面端麦克风输入、通道语音与助手语音播报复用同一套校验契约与纯文本清洗分片函数。
 * @updated 2026-12-15T23:25:00+08:00
 */
import { z } from 'zod';

export {
  voiceTtsDesignResultSchema,
  voiceTtsDiscoveryResultSchema,
  voiceTtsPresetActionResultSchema,
  voiceTtsPresetAudioResultSchema,
  voiceTtsSynthesizeRequestSchema,
  voiceTtsTestResultSchema,
  type VoiceTtsDesignResult,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsPresetActionResult,
  type VoiceTtsPresetAudioResult,
  type VoiceTtsSynthesizeRequest,
  type VoiceTtsTestResult,
} from './providers/voice-tts.js';

export {
  cleanMarkdownForTts,
  splitTtsChunks,
  type CleanMarkdownForTtsOptions,
  type SplitTtsChunksOptions,
} from './providers/voice-tts-text.js';

export const voiceTranscribeRequestSchema = z.strictObject({
  audioBase64: z.string().min(1).max(10_000_000),
  mimeType: z.string().min(1).max(120).default('audio/wav'),
  model: z.string().min(1).max(120).optional(),
  language: z.string().min(1).max(32).optional(),
});

export type VoiceTranscribeRequest = z.infer<typeof voiceTranscribeRequestSchema>;

export const voiceTranscribeResultSchema = z.strictObject({
  text: z.string(),
  model: z.string(),
  protocol: z.enum(['google-gemini', 'openai-whisper']),
});

export type VoiceTranscribeResult = z.infer<typeof voiceTranscribeResultSchema>;
