/**
 * @file 解析语音转文字（STT）目标端点、协议兼容性与凭据。
 * @implementation 过滤兼容 Gemini 与 OpenAI Whisper 协议的模型提供商，解析全局或覆盖配置下的目标地址、模型与密钥。
 * @updated 2026-12-26T13:25:00Z
 */
import { AppError } from '#shared/errors.js';
import type {
  AppConfig,
  ProviderEndpoint,
  VoiceSttConfig,
  VoiceSttProtocol,
} from '#shared/types.js';
import {
  getStoredProviderSecret,
  resolveProviderToken,
  VOICE_STT_SECRET_KEY,
} from '#server/modules/providers/index.js';

export interface ResolvedVoiceSttTarget {
  protocol: 'google-gemini' | 'openai-whisper';
  apiKey: string;
  baseUrl: string;
  model: string;
  language?: string;
}

export type VoiceSttWireProtocol = Exclude<VoiceSttProtocol, 'auto'>;

export interface VoiceSttProviderEntry {
  id: string;
  name: string;
  protocol: ProviderEndpoint['protocol'];
}

const DEFAULT_GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_BASE = 'https://api.openai.com/v1';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini-transcribe';

const STT_COMPATIBLE_PROTOCOLS = new Set<ProviderEndpoint['protocol']>([
  'google-gemini',
  'openai-responses',
  'openai-chat',
]);

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/u, '');
}

function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function findConfiguredProvider(
  providers: readonly ProviderEndpoint[],
  providerId?: string,
): ProviderEndpoint | undefined {
  if (!providerId) return undefined;
  return providers.find((p) => p.id === providerId && p.enabled !== false);
}

function providerHasUsableAuth(provider: ProviderEndpoint): boolean {
  if (provider.authScheme === 'none') return true;
  return resolveProviderToken(provider).length > 0;
}

export function isVoiceSttCompatibleProvider(provider: ProviderEndpoint): boolean {
  return STT_COMPATIBLE_PROTOCOLS.has(provider.protocol);
}

export function sttProtocolForProvider(provider: ProviderEndpoint): VoiceSttWireProtocol {
  if (provider.protocol === 'google-gemini') return 'google-gemini';
  if (provider.protocol === 'openai-responses' || provider.protocol === 'openai-chat') {
    return 'openai-whisper';
  }
  throw new AppError(
    'STT_UNAVAILABLE',
    `模型提供方「${provider.name}」使用 ${provider.protocol} 协议，不支持语音识别；请选择 Google Gemini 或 OpenAI 兼容（Whisper）提供方。`,
    400,
  );
}

export function listVoiceSttProviders(
  config: Pick<AppConfig, 'providers'>,
): VoiceSttProviderEntry[] {
  return (config.providers ?? [])
    .filter(
      (provider) =>
        provider.enabled !== false &&
        isVoiceSttCompatibleProvider(provider) &&
        providerHasUsableAuth(provider),
    )
    .map((provider) => ({ id: provider.id, name: provider.name, protocol: provider.protocol }));
}

export function resolveVoiceSttTarget(
  config: Pick<AppConfig, 'providers' | 'voiceStt'>,
  options: { secretOverride?: string | null; voiceSttOverride?: VoiceSttConfig } = {},
): ResolvedVoiceSttTarget {
  const stt: VoiceSttConfig = options.voiceSttOverride ?? config.voiceStt ?? { protocol: 'auto' };
  const providers = (config.providers ?? []).filter((p) => p.enabled !== false);
  const customSecret =
    options.secretOverride !== undefined
      ? (options.secretOverride?.trim() ?? '')
      : (getStoredProviderSecret(VOICE_STT_SECRET_KEY)?.trim() ?? '');
  const linkedProvider = findConfiguredProvider(providers, stt.providerId);
  if (stt.providerId) {
    if (!linkedProvider) {
      throw new AppError(
        'STT_UNAVAILABLE',
        `语音识别绑定的模型提供方「${stt.providerId}」不存在或已停用，请在「设置 → 语音识别（STT）」重新选择。`,
        400,
      );
    }
    if (!isVoiceSttCompatibleProvider(linkedProvider)) {
      throw new AppError(
        'STT_UNAVAILABLE',
        `模型提供方「${linkedProvider.name}」使用 ${linkedProvider.protocol} 协议，不提供语音识别接口；请改选 Google Gemini 或 OpenAI 兼容（Whisper）提供方，或选择「不绑定」使用自定义地址。`,
        400,
      );
    }
    const linkedWireProtocol = sttProtocolForProvider(linkedProvider);
    if (stt.protocol !== 'auto' && stt.protocol !== linkedWireProtocol) {
      throw new AppError(
        'STT_UNAVAILABLE',
        `语音识别协议（${stt.protocol}）与绑定提供方「${linkedProvider.name}」支持的协议（${linkedWireProtocol}）不一致，请统一后重试。`,
        400,
      );
    }
  }
  const envModel = process.env.ATELIER_STT_MODEL?.trim();
  const language = stt.language?.trim() || undefined;

  const resolveGemini = (
    preferredProvider?: ProviderEndpoint,
    opts: { useCustomBaseUrl?: boolean } = {},
  ): ResolvedVoiceSttTarget | null => {
    const useCustomBaseUrl = opts.useCustomBaseUrl ?? true;
    const provider =
      preferredProvider ??
      providers.find((p) => p.protocol === 'google-gemini' && Boolean(resolveProviderToken(p)));
    const apiKey =
      customSecret ||
      (provider ? (resolveProviderToken(provider) ?? '') : '') ||
      process.env.GEMINI_API_KEY?.trim() ||
      process.env.GOOGLE_API_KEY?.trim() ||
      '';
    const baseUrl = trimTrailingSlash(
      (useCustomBaseUrl ? stt.baseUrl : undefined) || provider?.baseUrl || DEFAULT_GEMINI_BASE,
    );
    if (!apiKey && !isLocalEndpoint(baseUrl)) return null;
    const model = (
      stt.model ||
      envModel ||
      provider?.models?.[0]?.trim() ||
      DEFAULT_GEMINI_MODEL
    ).replace(/^models\//u, '');
    return { protocol: 'google-gemini', apiKey, baseUrl, model, language };
  };

  const resolveOpenAiWhisper = (
    preferredProvider?: ProviderEndpoint,
    opts: { useCustomBaseUrl?: boolean } = {},
  ): ResolvedVoiceSttTarget | null => {
    const useCustomBaseUrl = opts.useCustomBaseUrl ?? true;
    const provider =
      preferredProvider ??
      providers.find(
        (p) =>
          (p.protocol === 'openai-responses' || p.protocol === 'openai-chat') &&
          Boolean(resolveProviderToken(p)),
      );
    const apiKey =
      customSecret ||
      (provider ? (resolveProviderToken(provider) ?? '') : '') ||
      process.env.OPENAI_API_KEY?.trim() ||
      '';
    const baseUrl = trimTrailingSlash(
      (useCustomBaseUrl ? stt.baseUrl : undefined) || provider?.baseUrl || DEFAULT_OPENAI_BASE,
    );
    if (!apiKey && !isLocalEndpoint(baseUrl)) return null;
    const model = stt.model || envModel || DEFAULT_OPENAI_MODEL;
    return { protocol: 'openai-whisper', apiKey, baseUrl, model, language };
  };

  if (stt.protocol === 'google-gemini') {
    const target = resolveGemini(linkedProvider);
    if (target) return target;
    throw new AppError(
      'STT_UNAVAILABLE',
      '未检测到可用的 Google Gemini 语音识别密钥，请在「设置 → 语音识别（STT）」或模型提供商中配置 API Key。',
      400,
    );
  }

  if (stt.protocol === 'openai-whisper') {
    const target = resolveOpenAiWhisper(linkedProvider);
    if (target) return target;
    throw new AppError(
      'STT_UNAVAILABLE',
      '未检测到可用的 OpenAI 兼容语音识别密钥或本地服务地址，请在「设置 → 语音识别（STT）」中配置。',
      400,
    );
  }

  if (linkedProvider) {
    const inferred = sttProtocolForProvider(linkedProvider);
    const target =
      inferred === 'google-gemini'
        ? resolveGemini(linkedProvider, { useCustomBaseUrl: false })
        : resolveOpenAiWhisper(linkedProvider, { useCustomBaseUrl: false });
    if (target) return target;
  }

  const geminiTarget = resolveGemini(undefined, { useCustomBaseUrl: false });
  if (geminiTarget) return geminiTarget;

  const openAiTarget = resolveOpenAiWhisper();
  if (openAiTarget) return openAiTarget;

  throw new AppError(
    'STT_UNAVAILABLE',
    '未检测到可用的语音识别服务，请在「设置 → 语音识别（STT）」中配置 Gemini 或 OpenAI 兼容（Whisper）后端。',
    400,
  );
}
