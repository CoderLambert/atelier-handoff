/**
 * @file 代理语音识别、语音播报连通性测试与 Voice Studio 预设管理调用。
 * @implementation 统一解析临时覆盖的 STT/TTS 配置并委托给 server/modules/voice 领域接口执行探测、能力发现与音色预设操作。
 * @updated 2026-12-26T13:15:00Z
 */
import {
  AppError,
  voiceSttConfigSchema,
  voiceTtsConfigSchema,
  type AppConfig,
  type VoiceSttConfig,
  type VoiceSttTestResult,
  type VoiceTtsConfig,
  type VoiceTtsDesignResult,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsPresetActionResult,
  type VoiceTtsPresetAudioResult,
  type VoiceTtsTestResult,
} from '#shared/types.js';
import {
  deleteVoiceTtsPreset,
  designVoiceTts,
  discoverVoiceTtsCapabilities,
  getVoiceTtsPresetAudio,
  saveVoiceTtsPreset,
  testVoiceSttConnection,
  testVoiceTtsConnection,
} from '#server/modules/voice/index.js';

export function parseVoiceTtsOverride(
  fallback: VoiceTtsConfig | undefined,
  override?: VoiceTtsConfig,
): VoiceTtsConfig | undefined {
  if (override === undefined) return fallback;
  const parsed = voiceTtsConfigSchema.safeParse(override);
  if (!parsed.success) {
    throw new AppError('INVALID_VOICE_TTS', '语音播报配置无效，请检查地址、语速与模型格式。');
  }
  return {
    engine: parsed.data.engine,
    gatewayMode: parsed.data.gatewayMode,
    ...(parsed.data.providerId ? { providerId: parsed.data.providerId } : {}),
    ...(parsed.data.baseUrl ? { baseUrl: parsed.data.baseUrl.replace(/\/+$/u, '') } : {}),
    ...(parsed.data.model ? { model: parsed.data.model } : {}),
    ...(parsed.data.voice ? { voice: parsed.data.voice } : {}),
    speed: parsed.data.speed,
    ...(parsed.data.stylePrompt ? { stylePrompt: parsed.data.stylePrompt } : {}),
    ...(parsed.data.language ? { language: parsed.data.language } : {}),
    autoPlay: parsed.data.autoPlay,
    autoPlayMaxChars: parsed.data.autoPlayMaxChars,
    codeBlockMode: parsed.data.codeBlockMode,
    stripLinks: parsed.data.stripLinks,
  };
}

export function createVoiceStudioProxy(effectiveConfig: () => AppConfig) {
  async function testVoiceStt(override?: {
    voiceStt?: VoiceSttConfig;
    voiceSttSecret?: string | null;
    voiceTtsSecret?: string | null;
  }): Promise<VoiceSttTestResult> {
    const base = effectiveConfig();
    let voiceStt = base.voiceStt;
    if (override?.voiceStt !== undefined) {
      const parsed = voiceSttConfigSchema.safeParse(override.voiceStt);
      if (!parsed.success) {
        throw new AppError('INVALID_VOICE_STT', '语音识别配置无效，请检查地址与模型格式。');
      }
      voiceStt = {
        protocol: parsed.data.protocol,
        ...(parsed.data.providerId ? { providerId: parsed.data.providerId } : {}),
        ...(parsed.data.baseUrl ? { baseUrl: parsed.data.baseUrl.replace(/\/+$/u, '') } : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
        ...(parsed.data.language ? { language: parsed.data.language } : {}),
      };
    }
    return await testVoiceSttConnection(base, {
      voiceStt,
      voiceSttSecret: override?.voiceSttSecret,
    });
  }

  async function testVoiceTts(override?: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    sampleText?: string;
    locale?: string;
  }): Promise<VoiceTtsTestResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, override?.voiceTts);
    return await testVoiceTtsConnection(base, {
      voiceTts,
      voiceTtsSecret: override?.voiceTtsSecret,
      sampleText: override?.sampleText,
      locale: override?.locale,
    });
  }

  async function discoverVoiceTts(override?: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
  }): Promise<VoiceTtsDiscoveryResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, override?.voiceTts);
    return await discoverVoiceTtsCapabilities(base, {
      voiceTts,
      voiceTtsSecret: override?.voiceTtsSecret,
    });
  }

  async function designVoiceTtsStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    text: string;
    instructions: string;
    language?: string;
    seed?: number;
    saveAsPreset?: string;
    emoMode?: number;
    emoText?: string;
  }): Promise<VoiceTtsDesignResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await designVoiceTts(base, { ...input, voiceTts });
  }

  async function saveVoiceTtsPresetStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
    audioBase64: string;
    emoMode?: number;
    emoText?: string;
    emoWeight?: number;
  }): Promise<VoiceTtsPresetActionResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await saveVoiceTtsPreset(base, { ...input, voiceTts });
  }

  async function getVoiceTtsPresetAudioStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
  }): Promise<VoiceTtsPresetAudioResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await getVoiceTtsPresetAudio(base, { ...input, voiceTts });
  }

  async function deleteVoiceTtsPresetStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
  }): Promise<VoiceTtsPresetActionResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await deleteVoiceTtsPreset(base, { ...input, voiceTts });
  }

  return {
    testVoiceStt,
    testVoiceTts,
    discoverVoiceTts,
    designVoiceTtsStudio,
    saveVoiceTtsPresetStudio,
    getVoiceTtsPresetAudioStudio,
    deleteVoiceTtsPresetStudio,
  };
}
