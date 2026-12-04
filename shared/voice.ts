/**
 * @file 定义通用语音转文字（STT）接口的请求与响应结构。
 * @implementation 供桌面端麦克风输入与通道语音复用同一套校验契约。
 * @updated 2026-12-03T01:15:00-06:00
 */
import { z } from 'zod';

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
