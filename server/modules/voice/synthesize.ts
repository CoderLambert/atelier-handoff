/**
 * @file 通用多协议语音播报（TTS）编排模块，支持 Google Gemini 与火山方舟 Agent Plan（Seed-TTS 2.0）。
 * @implementation 负责解析全局 AppConfig.voiceTts 目标与凭据（支持一键关联兼容模型提供商密钥或独立 0600 密钥）、下发可用提供商清单、执行音频合成与设置页试听测试。
 * @updated 2026-12-15T14:20:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  defaultVoiceTtsConfig,
  GEMINI_TTS_DEFAULT_BASE_URL,
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_RESOURCE_ID,
  type AppConfig,
  type ProviderEndpoint,
  type VoiceTtsConfig,
  type VoiceTtsEngine,
  type VoiceTtsGatewayMode,
  type VoiceTtsSynthesizeRequest,
  type VoiceTtsTestResult,
} from '#shared/types.js';
import type { Store } from '#server/store.js';
import {
  getStoredProviderSecret,
  resolveProviderToken,
  VOICE_TTS_SECRET_KEY,
} from '#server/modules/providers/index.js';
import { synthesizeWithGeminiTts } from './gemini-tts.js';
import { resolveVolcengineTtsEndpoint, synthesizeWithVolcengineTts } from './volcengine-tts.js';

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
  const timeoutSignal = AbortSignal.timeout(30_000);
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

    const signal = AbortSignal.timeout(20_000);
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
