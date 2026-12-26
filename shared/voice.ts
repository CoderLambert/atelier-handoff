/**
 * @file 定义通用语音转文字（STT）与语音播报（TTS）接口的请求、响应及文本处理契约。
 * @implementation 供桌面端麦克风输入、通道语音与助手语音播报复用同一套校验契约与纯文本清洗分片函数，并沉淀 STT/TTS 测试、发现、音色设计与预设管理请求 Schema。
 * @updated 2026-12-26T04:17:00-08:00
 */
import { z } from 'zod';
import { voiceSttConfigSchema } from './providers/providers.js';
import { voiceTtsConfigSchema } from './providers/voice-tts.js';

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

export const voiceTranscribeResultSchema = z.looseObject({
  text: z.string(),
  model: z.string(),
  protocol: z.enum(['google-gemini', 'openai-whisper']),
});

export type VoiceTranscribeResult = z.infer<typeof voiceTranscribeResultSchema>;

export const voiceSttTestRequestSchema = z
  .object({
    voiceStt: voiceSttConfigSchema.optional(),
    voiceSttSecret: z.string().max(4096).nullable().optional(),
  })
  .optional();

export type VoiceSttTestRequest = z.infer<typeof voiceSttTestRequestSchema>;

export const voiceTtsTestRequestSchema = z
  .object({
    voiceTts: voiceTtsConfigSchema.optional(),
    voiceTtsSecret: z.string().max(4096).nullable().optional(),
    sampleText: z.string().trim().min(1).max(200).optional(),
    locale: z.string().trim().min(1).max(32).optional(),
  })
  .optional();

export type VoiceTtsTestRequest = z.infer<typeof voiceTtsTestRequestSchema>;

export const voiceTtsDiscoverRequestSchema = z
  .object({
    voiceTts: voiceTtsConfigSchema.optional(),
    voiceTtsSecret: z.string().max(4096).nullable().optional(),
  })
  .optional();

export type VoiceTtsDiscoverRequest = z.infer<typeof voiceTtsDiscoverRequestSchema>;

export const voiceTtsDesignRequestSchema = z.object({
  voiceTts: voiceTtsConfigSchema.optional(),
  voiceTtsSecret: z.string().max(4096).nullable().optional(),
  text: z.string().trim().min(1).max(2000),
  instructions: z.string().trim().min(1).max(500),
  language: z.string().trim().min(1).max(32).optional(),
  seed: z.number().int().optional(),
  saveAsPreset: z.string().trim().min(1).max(120).optional(),
  emoMode: z.number().int().min(0).max(3).optional(),
  emoText: z.string().trim().max(300).optional(),
});

export type VoiceTtsDesignRequest = z.infer<typeof voiceTtsDesignRequestSchema>;

export const voiceTtsPresetSaveRequestSchema = z.object({
  voiceTts: voiceTtsConfigSchema.optional(),
  voiceTtsSecret: z.string().max(4096).nullable().optional(),
  name: z.string().trim().min(1).max(120),
  audioBase64: z.string().min(16).max(10_000_000),
  emoMode: z.number().int().min(0).max(3).optional(),
  emoText: z.string().trim().max(300).optional(),
  emoWeight: z.number().min(0).max(1).optional(),
});

export type VoiceTtsPresetSaveRequest = z.infer<typeof voiceTtsPresetSaveRequestSchema>;

export const voiceTtsPresetNameRequestSchema = z.object({
  voiceTts: voiceTtsConfigSchema.optional(),
  voiceTtsSecret: z.string().max(4096).nullable().optional(),
  name: z.string().trim().min(1).max(120),
});

export type VoiceTtsPresetNameRequest = z.infer<typeof voiceTtsPresetNameRequestSchema>;
