/**
 * @file 通用多协议语音播报（TTS）编排模块，支持 Google Gemini、火山方舟 Agent Plan（Seed-TTS 2.0）与 OpenAI 兼容端点。
 * @implementation 负责解析全局 AppConfig.voiceTts 目标与凭据（支持一键关联兼容模型提供商密钥或独立 0600 密钥，本地回环免密）、下发可用提供商清单、执行音频合成、音色能力探测与设置页试听测试。
 * @updated 2026-12-15T23:25:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  defaultVoiceTtsConfig,
  GEMINI_TTS_DEFAULT_BASE_URL,
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL,
  OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL,
  OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_RESOURCE_ID,
  type AppConfig,
  type ProviderEndpoint,
  type VoiceTtsConfig,
  type VoiceTtsDesignResult,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsEngine,
  type VoiceTtsGatewayMode,
  type VoiceTtsPresetActionResult,
  type VoiceTtsPresetAudioResult,
  type VoiceTtsSynthesizeRequest,
  type VoiceTtsTestResult,
} from '#shared/types.js';
import type { Store } from '#server/store.js';
import {
  getStoredProviderSecret,
  resolveProviderToken,
  VOICE_TTS_SECRET_KEY,
} from '#server/modules/providers/index.js';
import { synthesizeWithGeminiTts } from './gemini-client.js';
import {
  buildOpenAiTtsBaseUrl,
  deleteOpenAiTtsPreset,
  designOpenAiTtsVoice,
  discoverOpenAiTtsCapabilities,
  fetchOpenAiTtsPresetAudio,
  saveOpenAiTtsPresetFromAudio,
  synthesizeWithOpenAiTts,
} from './openai-client.js';
import { resolveVolcengineTtsEndpoint, synthesizeWithVolcengineTts } from './volcengine-client.js';

export interface VoiceTtsProviderEntry {
  id: string;
  name: string;
  protocol: ProviderEndpoint['protocol'];
  engine: VoiceTtsEngine;
}

export interface ResolvedVoiceTtsTarget {
  engine: VoiceTtsEngine;
  apiKey: string;
  baseUrl: string;
  gatewayMode: VoiceTtsGatewayMode;
  model: string;
  voice: string;
  speed: number;
  stylePrompt?: string;
  language?: string;
}

export interface VoiceSynthesizeResult {
  audio: Buffer;
  mimeType: string;
  engine: VoiceTtsEngine;
  model: string;
  voice: string;
}

const VOLCENGINE_ID_SET = new Set([
  'ark-plan',
  'agent-plan',
  'volcengine-plan',
  'volcengine-coding-plan',
  'volcengine',
  'ark',
  'doubao',
]);

function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function isVolcengineProvider(provider: ProviderEndpoint): boolean {
  if (VOLCENGINE_ID_SET.has(provider.id.toLowerCase())) return true;
  try {
    const host = new URL(provider.baseUrl).hostname.toLowerCase();
    return (
      host.endsWith('.volces.com') || host === 'volces.com' || host === 'openspeech.bytedance.com'
    );
  } catch {
    return false;
  }
}

export function ttsEngineForProvider(provider: ProviderEndpoint): VoiceTtsEngine | undefined {
  if (provider.protocol === 'google-gemini') return 'google-gemini';
  if (isVolcengineProvider(provider)) return 'volcengine-agent-plan';
  if (provider.protocol === 'openai-responses' || provider.protocol === 'openai-chat') {
    return 'openai-compatible';
  }
  return undefined;
}

export function isVoiceTtsCompatibleProvider(
  provider: ProviderEndpoint,
  engine?: VoiceTtsEngine,
): boolean {
  const matched = ttsEngineForProvider(provider);
  if (!matched) return false;
  return engine ? matched === engine : true;
}

function providerHasUsableAuth(provider: ProviderEndpoint): boolean {
  if (provider.authScheme === 'none') return true;
  return resolveProviderToken(provider).length > 0;
}

/**
 * Single source of truth for the TTS provider picker: enabled providers whose credentials can be
 * reused for Google Gemini TTS or Volcengine Agent Plan TTS.
 */
export function listVoiceTtsProviders(
  config: Pick<AppConfig, 'providers'>,
): VoiceTtsProviderEntry[] {
  const entries: VoiceTtsProviderEntry[] = [];
  for (const provider of config.providers ?? []) {
    if (provider.enabled === false) continue;
    const engine = ttsEngineForProvider(provider);
    if (!engine) continue;
    if (!providerHasUsableAuth(provider)) continue;
    entries.push({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
      engine,
    });
  }
  return entries;
}

function findEnabledProvider(
  providers: readonly ProviderEndpoint[],
  providerId?: string,
): ProviderEndpoint | undefined {
  if (!providerId) return undefined;
  return providers.find((provider) => provider.id === providerId && provider.enabled !== false);
}

export function resolveVoiceTtsTarget(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  options: {
    secretOverride?: string | null;
    voiceTtsOverride?: VoiceTtsConfig;
    requestOverride?: Partial<VoiceTtsSynthesizeRequest>;
  } = {},
): ResolvedVoiceTtsTarget {
  const saved: VoiceTtsConfig = {
    ...defaultVoiceTtsConfig(),
    ...(options.voiceTtsOverride ?? config.voiceTts ?? {}),
  };
  const engine: VoiceTtsEngine = options.requestOverride?.engine ?? saved.engine;
  const providers = (config.providers ?? []).filter((p) => p.enabled !== false);
  const customSecret =
    options.secretOverride !== undefined
      ? (options.secretOverride?.trim() ?? '')
      : (getStoredProviderSecret(VOICE_TTS_SECRET_KEY)?.trim() ?? '');

  const linkedProvider = findEnabledProvider(providers, saved.providerId);
  if (saved.providerId) {
    if (!linkedProvider) {
      throw new AppError(
        'TTS_UNAVAILABLE',
        `语音播报绑定的模型提供方「${saved.providerId}」不存在或已停用，请在「设置 → 语音」中重新选择。`,
        400,
      );
    }
    const linkedEngine = ttsEngineForProvider(linkedProvider);
    if (!linkedEngine || linkedEngine !== engine) {
      throw new AppError(
        'TTS_UNAVAILABLE',
        `模型提供方「${linkedProvider.name}」与当前语音播报引擎（${engine}）不兼容，请切换提供方或填写独立 API Key。`,
        400,
      );
    }
  }

  const speed = options.requestOverride?.speed ?? saved.speed ?? 1.0;
  const stylePrompt =
    options.requestOverride?.stylePrompt !== undefined
      ? options.requestOverride.stylePrompt.trim() || undefined
      : saved.stylePrompt?.trim() || undefined;
  const language =
    options.requestOverride?.language !== undefined
      ? options.requestOverride.language.trim() || undefined
      : saved.language?.trim() || undefined;

  if (engine === 'google-gemini') {
    const fallbackProvider =
      linkedProvider ??
      providers.find(
        (provider) =>
          provider.protocol === 'google-gemini' && Boolean(resolveProviderToken(provider)),
      );
    const linkedToken = linkedProvider ? resolveProviderToken(linkedProvider) : '';
    const fallbackToken = fallbackProvider ? resolveProviderToken(fallbackProvider) : '';
    const apiKey =
      (linkedProvider ? linkedToken || customSecret : customSecret || fallbackToken) ||
      process.env.GEMINI_API_KEY?.trim() ||
      process.env.GOOGLE_API_KEY?.trim() ||
      '';
    const baseUrl = (
      saved.baseUrl?.trim() ||
      fallbackProvider?.baseUrl?.trim() ||
      GEMINI_TTS_DEFAULT_BASE_URL
    ).replace(/\/+$/u, '');

    if (!apiKey && !isLocalEndpoint(baseUrl)) {
      throw new AppError(
        'TTS_UNAVAILABLE',
        '未检测到可用的 Google Gemini 语音播报密钥，请在「设置 → 语音」关联提供商或填写 API Key。',
        400,
      );
    }
    const model = (
      options.requestOverride?.model?.trim() ||
      saved.model?.trim() ||
      GEMINI_TTS_DEFAULT_MODEL
    ).replace(/^models\//u, '');
    const voice =
      options.requestOverride?.voice?.trim() || saved.voice?.trim() || GEMINI_TTS_DEFAULT_VOICE;

    return {
      engine,
      apiKey,
      baseUrl,
      gatewayMode: saved.gatewayMode ?? 'plan',
      model,
      voice,
      speed,
      stylePrompt,
      language,
    };
  }

  if (engine === 'openai-compatible') {
    const linkedToken = linkedProvider ? resolveProviderToken(linkedProvider) : '';
    const apiKey =
      (linkedProvider ? linkedToken || customSecret : customSecret) ||
      process.env.OPENAI_TTS_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim() ||
      '';
    const rawBaseUrl =
      saved.baseUrl?.trim() ||
      linkedProvider?.baseUrl?.trim() ||
      OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL;
    const baseUrl = buildOpenAiTtsBaseUrl(rawBaseUrl);

    if (!apiKey && !isLocalEndpoint(baseUrl)) {
      throw new AppError(
        'TTS_UNAVAILABLE',
        '未检测到可用的 OpenAI 兼容语音播报密钥，请在「设置 → 语音」关联提供商或填写 API Key（本地回环地址可留空）。',
        400,
      );
    }

    const model =
      options.requestOverride?.model?.trim() ||
      saved.model?.trim() ||
      OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL;
    const voice =
      options.requestOverride?.voice?.trim() ||
      saved.voice?.trim() ||
      OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE;

    return {
      engine,
      apiKey,
      baseUrl,
      gatewayMode: saved.gatewayMode ?? 'plan',
      model,
      voice,
      speed,
      stylePrompt,
      language,
    };
  }

  // volcengine-agent-plan
  const fallbackVolcProvider =
    linkedProvider ??
    providers.find(
      (provider) => isVolcengineProvider(provider) && Boolean(resolveProviderToken(provider)),
    );
  const linkedVolcToken = linkedProvider ? resolveProviderToken(linkedProvider) : '';
  const fallbackVolcToken = fallbackVolcProvider ? resolveProviderToken(fallbackVolcProvider) : '';
  const apiKey =
    (linkedProvider ? linkedVolcToken || customSecret : customSecret || fallbackVolcToken) ||
    process.env.VOLCENGINE_TTS_API_KEY?.trim() ||
    process.env.ARK_API_KEY?.trim() ||
    '';

  const gatewayMode: VoiceTtsGatewayMode = saved.gatewayMode ?? 'plan';
  const baseUrl = resolveVolcengineTtsEndpoint(saved.baseUrl, gatewayMode);

  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    throw new AppError(
      'TTS_UNAVAILABLE',
      '未检测到可用的火山方舟 Agent Plan 语音播报密钥，请在「设置 → 语音」关联 ark-plan 或填写 API Key。',
      400,
    );
  }

  const model =
    options.requestOverride?.model?.trim() || saved.model?.trim() || VOLCENGINE_TTS_RESOURCE_ID;
  const voice =
    options.requestOverride?.voice?.trim() || saved.voice?.trim() || VOLCENGINE_TTS_DEFAULT_VOICE;

  return {
    engine,
    apiKey,
    baseUrl,
    gatewayMode,
    model,
    voice,
    speed,
    stylePrompt,
    language,
  };
}

export async function synthesizeSpeech(
  store: Pick<Store, 'config'>,
  input: VoiceTtsSynthesizeRequest,
  options: { signal?: AbortSignal; fetcher?: typeof fetch } = {},
): Promise<VoiceSynthesizeResult> {
  const fetcher = options.fetcher ?? fetch;
  const target = resolveVoiceTtsTarget(store.config(), { requestOverride: input });
  const timeoutMs = target.engine === 'openai-compatible' ? 120_000 : 30_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;

  if (target.engine === 'volcengine-agent-plan') {
    const result = await synthesizeWithVolcengineTts(
      {
        apiKey: target.apiKey,
        baseUrl: target.baseUrl,
        gatewayMode: target.gatewayMode,
        model: target.model,
        voice: target.voice,
        text: input.text,
        speed: target.speed,
        stylePrompt: target.stylePrompt,
        format: input.format,
        signal,
      },
      fetcher,
    );
    return {
      audio: result.audio,
      mimeType: result.mimeType,
      engine: 'volcengine-agent-plan',
      model: result.model,
      voice: result.voice,
    };
  }

  if (target.engine === 'openai-compatible') {
    const result = await synthesizeWithOpenAiTts(
      {
        apiKey: target.apiKey,
        baseUrl: target.baseUrl,
        model: target.model,
        voice: target.voice,
        text: input.text,
        speed: target.speed,
        stylePrompt: target.stylePrompt,
        language: target.language,
        format: input.format,
        signal,
      },
      fetcher,
    );
    return {
      audio: result.audio,
      mimeType: result.mimeType,
      engine: 'openai-compatible',
      model: result.model,
      voice: result.voice,
    };
  }

  const result = await synthesizeWithGeminiTts(
    {
      apiKey: target.apiKey,
      baseUrl: target.baseUrl,
      model: target.model,
      voice: target.voice,
      text: input.text,
      language: target.language,
      stylePrompt: target.stylePrompt,
      signal,
    },
    fetcher,
  );
  return {
    audio: result.audio,
    mimeType: result.mimeType,
    engine: 'google-gemini',
    model: result.model,
    voice: result.voice,
  };
}

const DEFAULT_SAMPLE_TEXT_ZH = '你好，这是语音播报试听测试。';
const DEFAULT_SAMPLE_TEXT_EN = 'Hello, this is a voice playback test.';

export async function testVoiceTtsConnection(
  config: Pick<AppConfig, 'providers' | 'voiceTts'>,
  override: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    sampleText?: string;
    locale?: string;
  } = {},
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsTestResult> {
  const started = Date.now();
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
    const sampleText =
      override.sampleText?.trim() ||
      (override.locale?.toLowerCase().startsWith('en')
        ? DEFAULT_SAMPLE_TEXT_EN
        : DEFAULT_SAMPLE_TEXT_ZH);

    const signal = AbortSignal.timeout(target.engine === 'openai-compatible' ? 60_000 : 20_000);
    const result =
      target.engine === 'volcengine-agent-plan'
        ? await synthesizeWithVolcengineTts(
            {
              apiKey: target.apiKey,
              baseUrl: target.baseUrl,
              gatewayMode: target.gatewayMode,
              model: target.model,
              voice: target.voice,
              text: sampleText,
              speed: target.speed,
              stylePrompt: target.stylePrompt,
              signal,
            },
            fetcher,
          )
        : target.engine === 'openai-compatible'
          ? await synthesizeWithOpenAiTts(
              {
                apiKey: target.apiKey,
                baseUrl: target.baseUrl,
                model: target.model,
                voice: target.voice,
                text: sampleText,
                speed: target.speed,
                stylePrompt: target.stylePrompt,
                language: target.language,
                signal,
              },
              fetcher,
            )
          : await synthesizeWithGeminiTts(
              {
                apiKey: target.apiKey,
                baseUrl: target.baseUrl,
                model: target.model,
                voice: target.voice,
                text: sampleText,
                language: target.language,
                stylePrompt: target.stylePrompt,
                signal,
              },
              fetcher,
            );

    return {
      ok: true,
      engine: target.engine,
      model: result.model,
      voice: result.voice,
      latencyMs: Date.now() - started,
      mimeType: result.mimeType,
      audioBase64: result.audio.toString('base64'),
    };
  } catch (error) {
    return {
      ok: false,
      engine: override.voiceTts?.engine ?? config.voiceTts?.engine,
      latencyMs: Date.now() - started,
      message: redact(error instanceof Error ? error.message : String(error)),
    };
  }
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
