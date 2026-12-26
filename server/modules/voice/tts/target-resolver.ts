/**
 * @file 解析语音播报（TTS）目标端点、引擎兼容性与凭据。
 * @implementation 支持 Google Gemini、火山方舟 Agent Plan 与 OpenAI 兼容引擎的提供商筛选与密钥优先级解析（本地回环免密）。
 * @updated 2026-12-26T13:25:00Z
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
  type VoiceTtsEngine,
  type VoiceTtsGatewayMode,
  type VoiceTtsSynthesizeRequest,
} from '#shared/types.js';
import {
  getStoredProviderSecret,
  resolveProviderToken,
  VOICE_TTS_SECRET_KEY,
} from '#server/modules/providers/index.js';
import { buildOpenAiTtsBaseUrl } from './openai-client.js';
import { resolveVolcengineTtsEndpoint } from './volcengine-client.js';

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

function providerHasUsableAuth(provider: ProviderEndpoint): boolean {
  if (provider.authScheme === 'none') return true;
  return resolveProviderToken(provider).length > 0;
}

function findEnabledProvider(
  providers: readonly ProviderEndpoint[],
  providerId?: string,
): ProviderEndpoint | undefined {
  if (!providerId) return undefined;
  return providers.find((provider) => provider.id === providerId && provider.enabled !== false);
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

export function listVoiceTtsProviders(
  config: Pick<AppConfig, 'providers'>,
): VoiceTtsProviderEntry[] {
  const entries: VoiceTtsProviderEntry[] = [];
  for (const provider of config.providers ?? []) {
    if (provider.enabled === false) continue;
    const engine = ttsEngineForProvider(provider);
    if (!engine || !providerHasUsableAuth(provider)) continue;
    entries.push({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
      engine,
    });
  }
  return entries;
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
