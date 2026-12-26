/**
 * @file 编排 Voice Studio 音色能力探测、角色音色设计与预设管理用例。
 * @implementation 复用 TTS 目标解析强制定向 OpenAI 兼容网关，调用 openai-voices 客户端并提供统一超时与脱敏错误封装。
 * @updated 2026-12-26T13:25:00Z
 */
import {
  defaultVoiceTtsConfig,
  type AppConfig,
  type VoiceTtsConfig,
  type VoiceTtsDesignResult,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsPresetActionResult,
  type VoiceTtsPresetAudioResult,
} from '#shared/types.js';
import {
  deleteOpenAiTtsPreset,
  designOpenAiTtsVoice,
  discoverOpenAiTtsCapabilities,
  fetchOpenAiTtsPresetAudio,
  saveOpenAiTtsPresetFromAudio,
} from './openai-voices.js';
import { resolveVoiceTtsTarget, type ResolvedVoiceTtsTarget } from './target-resolver.js';

function resolveOpenAiStudioTarget(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  override: { voiceTts?: VoiceTtsConfig; voiceTtsSecret?: string | null },
): ResolvedVoiceTtsTarget {
  const baseVoiceTts: VoiceTtsConfig = {
    ...defaultVoiceTtsConfig(),
    ...(override.voiceTts ?? config.voiceTts ?? {}),
    engine: 'openai-compatible',
  };
  return resolveVoiceTtsTarget(config, {
    voiceTtsOverride: baseVoiceTts,
    secretOverride: override.voiceTtsSecret,
  });
}

export async function discoverVoiceTtsCapabilities(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  override: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
  } = {},
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsDiscoveryResult> {
  let resolvedSecret = '';
  const redact = (msg: string): string => {
    let out = msg;
    const overrideSecret = override.voiceTtsSecret?.trim();
    if (overrideSecret) out = out.split(overrideSecret).join('[REDACTED]');
    if (resolvedSecret) out = out.split(resolvedSecret).join('[REDACTED]');
    return out;
  };
  try {
    const target = resolveVoiceTtsTarget(config, {
      voiceTtsOverride: override.voiceTts,
      secretOverride: override.voiceTtsSecret,
    });
    resolvedSecret = target.apiKey;
    if (target.engine !== 'openai-compatible') {
      return { ok: true, models: [], voices: [] };
    }
    return await discoverOpenAiTtsCapabilities(
      {
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        signal: AbortSignal.timeout(5_000),
      },
      fetcher,
    );
  } catch (error) {
    return {
      ok: false,
      models: [],
      voices: [],
      message: redact(error instanceof Error ? error.message : String(error)),
    };
  }
}

export async function designVoiceTts(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    text: string;
    instructions: string;
    language?: string;
    seed?: number;
    saveAsPreset?: string;
    emoMode?: number;
    emoText?: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsDesignResult> {
  const started = Date.now();
  try {
    const target = resolveOpenAiStudioTarget(config, input);
    return await designOpenAiTtsVoice(
      {
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        text: input.text,
        instructions: input.instructions,
        language: input.language,
        seed: input.seed,
        saveAsPreset: input.saveAsPreset,
        emoMode: input.emoMode,
        emoText: input.emoText,
        signal: AbortSignal.timeout(120_000),
      },
      fetcher,
    );
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function saveVoiceTtsPreset(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
    audioBase64: string;
    emoMode?: number;
    emoText?: string;
    emoWeight?: number;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsPresetActionResult> {
  try {
    const target = resolveOpenAiStudioTarget(config, input);
    return await saveOpenAiTtsPresetFromAudio(
      {
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        name: input.name,
        audioBase64: input.audioBase64,
        emoMode: input.emoMode,
        emoText: input.emoText,
        emoWeight: input.emoWeight,
        signal: AbortSignal.timeout(30_000),
      },
      fetcher,
    );
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function getVoiceTtsPresetAudio(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsPresetAudioResult> {
  try {
    const target = resolveOpenAiStudioTarget(config, input);
    return await fetchOpenAiTtsPresetAudio(
      {
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        name: input.name,
        signal: AbortSignal.timeout(15_000),
      },
      fetcher,
    );
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function deleteVoiceTtsPreset(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsPresetActionResult> {
  try {
    const target = resolveOpenAiStudioTarget(config, input);
    return await deleteOpenAiTtsPreset(
      {
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        name: input.name,
        signal: AbortSignal.timeout(15_000),
      },
      fetcher,
    );
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
