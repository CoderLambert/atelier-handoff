/**
 * @file 定义通用语音播报（TTS）配置契约、合成请求/试听响应 Schema 及三引擎默认预设。
 * @implementation 覆盖 Google Gemini API TTS、火山方舟 Agent Plan（Doubao Seed-TTS 2.0）与 OpenAI 兼容（本地/远程）TTS 配置项、严格提交态与前向兼容 Wire Schema 以及内置模型和音色清单。
 * @updated 2026-12-15T23:25:00+08:00
 */
import { z } from 'zod';
import { isSafeProviderEndpointUrl, providerEndpointIdSchema } from './providers.js';

export const voiceTtsEngines = [
  'google-gemini',
  'volcengine-agent-plan',
  'openai-compatible',
] as const;
export type VoiceTtsEngine = (typeof voiceTtsEngines)[number];

export const voiceTtsGatewayModes = ['plan', 'standard'] as const;
export type VoiceTtsGatewayMode = (typeof voiceTtsGatewayModes)[number];

export const voiceTtsCodeBlockModes = ['skip', 'announce'] as const;
export type VoiceTtsCodeBlockMode = (typeof voiceTtsCodeBlockModes)[number];

export const VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS = 1500;
export const VOICE_TTS_MIN_SPEED = 0.75;
export const VOICE_TTS_MAX_SPEED = 2.0;

export const GEMINI_TTS_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
export const GEMINI_TTS_DEFAULT_MODEL = 'gemini-2.5-flash-preview-tts';
export const GEMINI_TTS_DEFAULT_VOICE = 'Kore';

export const VOLCENGINE_TTS_PLAN_URL =
  'https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional';
export const VOLCENGINE_TTS_STANDARD_URL =
  'https://openspeech.bytedance.com/api/v3/tts/unidirectional';
export const VOLCENGINE_TTS_RESOURCE_ID = 'seed-tts-2.0';
export const VOLCENGINE_TTS_DEFAULT_VOICE = 'zh_female_vv_uranus_bigtts';

export interface VoiceTtsVoicePreset {
  id: string;
  label: string;
  language?: string;
}

export const GEMINI_TTS_MODEL_PRESETS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-flash-tts',
  'gemini-2.5-pro-preview-tts',
  'gemini-3.8-flash-lite-tts',
] as const;

export const GEMINI_TTS_VOICE_PRESETS: readonly VoiceTtsVoicePreset[] = [
  { id: 'Kore', label: 'Kore (Firm)' },
  { id: 'Puck', label: 'Puck (Upbeat)' },
  { id: 'Zephyr', label: 'Zephyr (Bright)' },
  { id: 'Charon', label: 'Charon (Informative)' },
  { id: 'Aoede', label: 'Aoede (Breezy)' },
  { id: 'Fenrir', label: 'Fenrir (Excitable)' },
  { id: 'Leda', label: 'Leda (Youthful)' },
  { id: 'Orus', label: 'Orus (Firm)' },
];

export const VOLCENGINE_TTS_MODEL_PRESETS = ['seed-tts-2.0'] as const;

/**
 * Seed-TTS 2.0 compatible speaker presets (1.0 speakers trigger 55000000 on seed-tts-2.0).
 */
export const VOLCENGINE_TTS_VOICE_PRESETS: readonly VoiceTtsVoicePreset[] = [
  { id: 'zh_female_vv_uranus_bigtts', label: 'Vivi 2.0 (中文/英文女声)', language: 'zh-CN' },
  { id: 'zh_female_xiaohe_uranus_bigtts', label: '小何 2.0 (中文女声)', language: 'zh-CN' },
  { id: 'zh_male_m191_uranus_bigtts', label: '云舟 2.0 (中文男声)', language: 'zh-CN' },
  { id: 'zh_male_taocheng_uranus_bigtts', label: '小天 2.0 (中文男声)', language: 'zh-CN' },
  { id: 'en_female_dacey_uranus_bigtts', label: 'Dacey 2.0 (English Female)', language: 'en-US' },
];

export const OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL = 'http://127.0.0.1:7862/v1';
export const OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL = 'auto';
export const OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE = 'alloy';

export const OPENAI_COMPATIBLE_TTS_MODEL_PRESETS = [
  'auto',
  'indextts-2.5',
  'qwen3-tts-voicedesign',
  'cosyvoice2',
  'tts-1',
  'gpt-4o-mini-tts',
] as const;

export const OPENAI_COMPATIBLE_TTS_VOICE_PRESETS: readonly VoiceTtsVoicePreset[] = [
  { id: 'alloy', label: 'alloy (默认 / Auto)' },
  { id: 'echo', label: 'echo' },
  { id: 'nova', label: 'nova' },
];

export const voiceTtsConfigSchema = z.object({
  engine: z.enum(voiceTtsEngines).default('google-gemini'),
  providerId: providerEndpointIdSchema.optional(),
  gatewayMode: z.enum(voiceTtsGatewayModes).default('plan'),
  baseUrl: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine(
      isSafeProviderEndpointUrl,
      'Remote TTS endpoints must use HTTPS without embedded credentials or query strings.',
    )
    .optional(),
  model: z.string().trim().min(1).max(200).regex(/^\S+$/u).optional(),
  voice: z.string().trim().min(1).max(160).regex(/^\S+$/u).optional(),
  speed: z.number().min(VOICE_TTS_MIN_SPEED).max(VOICE_TTS_MAX_SPEED).default(1.0),
  stylePrompt: z.string().trim().max(240).optional(),
  language: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/u)
    .optional(),
  autoPlay: z.boolean().default(false),
  autoPlayMaxChars: z
    .number()
    .int()
    .min(100)
    .max(20_000)
    .default(VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS),
  codeBlockMode: z.enum(voiceTtsCodeBlockModes).default('skip'),
  stripLinks: z.boolean().default(true),
});

export type VoiceTtsConfig = z.infer<typeof voiceTtsConfigSchema>;

/**
 * Forward-compatible wire schema for persisted AppConfig.voiceTts.
 */
export const voiceTtsConfigWireSchema: z.ZodType<VoiceTtsConfig> = z.looseObject({
  engine: z.enum(voiceTtsEngines).default('google-gemini'),
  providerId: z.string().optional(),
  gatewayMode: z.enum(voiceTtsGatewayModes).default('plan'),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  voice: z.string().optional(),
  speed: z.number().default(1.0),
  stylePrompt: z.string().optional(),
  language: z.string().optional(),
  autoPlay: z.boolean().default(false),
  autoPlayMaxChars: z.number().default(VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS),
  codeBlockMode: z.enum(voiceTtsCodeBlockModes).default('skip'),
  stripLinks: z.boolean().default(true),
});

export const voiceTtsOutputFormats = ['mp3', 'wav'] as const;
export type VoiceTtsOutputFormat = (typeof voiceTtsOutputFormats)[number];

export const voiceTtsSynthesizeRequestSchema = z.strictObject({
  text: z.string().trim().min(1).max(4000),
  engine: z.enum(voiceTtsEngines).optional(),
  model: z.string().trim().min(1).max(200).optional(),
  voice: z.string().trim().min(1).max(160).optional(),
  speed: z.number().min(VOICE_TTS_MIN_SPEED).max(VOICE_TTS_MAX_SPEED).optional(),
  stylePrompt: z.string().trim().max(240).optional(),
  language: z.string().trim().min(1).max(32).optional(),
  format: z.enum(voiceTtsOutputFormats).optional(),
});

export type VoiceTtsSynthesizeRequest = z.infer<typeof voiceTtsSynthesizeRequestSchema>;

export const voiceTtsTestResultSchema = z.looseObject({
  ok: z.boolean(),
  engine: z.string().optional(),
  model: z.string().optional(),
  voice: z.string().optional(),
  latencyMs: z.number(),
  mimeType: z.string().optional(),
  audioBase64: z.string().optional(),
  message: z.string().optional(),
});

export type VoiceTtsTestResult = z.infer<typeof voiceTtsTestResultSchema>;

export const voiceTtsDiscoveryModelSchema = z.looseObject({
  id: z.string(),
  available: z.boolean().optional(),
});

export const voiceTtsDiscoveryVoiceSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  engine: z.string().optional(),
  description: z.string().optional(),
  language: z.string().optional(),
});

export const voiceTtsDiscoveryResultSchema = z.looseObject({
  ok: z.boolean(),
  models: z.array(voiceTtsDiscoveryModelSchema).default([]),
  voices: z.array(voiceTtsDiscoveryVoiceSchema).default([]),
  backends: z
    .looseObject({
      indextts: z
        .looseObject({
          online: z.boolean(),
          presets: z.number().optional(),
        })
        .optional(),
      qwen3_tts: z
        .looseObject({
          online: z.boolean(),
          templates: z.number().optional(),
        })
        .optional(),
      cosyvoice: z
        .looseObject({
          online: z.boolean(),
        })
        .optional(),
    })
    .optional(),
  gpu: z
    .looseObject({
      name: z.string().optional(),
      memory_used_mib: z.number().optional(),
      memory_free_mib: z.number().optional(),
      memory_total_mib: z.number().optional(),
    })
    .optional(),
  message: z.string().optional(),
});

export type VoiceTtsDiscoveryModel = z.infer<typeof voiceTtsDiscoveryModelSchema>;
export type VoiceTtsDiscoveryVoice = z.infer<typeof voiceTtsDiscoveryVoiceSchema>;
export type VoiceTtsDiscoveryResult = z.infer<typeof voiceTtsDiscoveryResultSchema>;

export const voiceTtsDesignResultSchema = z.looseObject({
  ok: z.boolean(),
  latencyMs: z.number(),
  audioBase64: z.string().optional(),
  mimeType: z.string().optional(),
  savedPreset: z.string().optional(),
  message: z.string().optional(),
});

export type VoiceTtsDesignResult = z.infer<typeof voiceTtsDesignResultSchema>;

export const voiceTtsPresetActionResultSchema = z.looseObject({
  ok: z.boolean(),
  presetName: z.string().optional(),
  message: z.string().optional(),
});

export type VoiceTtsPresetActionResult = z.infer<typeof voiceTtsPresetActionResultSchema>;

export const voiceTtsPresetAudioResultSchema = z.looseObject({
  ok: z.boolean(),
  presetName: z.string().optional(),
  audioBase64: z.string().optional(),
  mimeType: z.string().optional(),
  message: z.string().optional(),
});

export type VoiceTtsPresetAudioResult = z.infer<typeof voiceTtsPresetAudioResultSchema>;

export function defaultVoiceTtsConfig(): VoiceTtsConfig {
  return {
    engine: 'google-gemini',
    gatewayMode: 'plan',
    speed: 1.0,
    autoPlay: false,
    autoPlayMaxChars: VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS,
    codeBlockMode: 'skip',
    stripLinks: true,
  };
}
