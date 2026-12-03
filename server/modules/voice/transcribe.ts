/**
 * @file 通用多协议语音转文字（STT）模块，支持 Google Gemini 与 OpenAI 兼容音频转写协议。
 * @implementation 按全局 AppConfig.voiceStt（自动 / Gemini / OpenAI 兼容 Whisper）解析端点与密钥，支持复用已有模型提供商或独立 0600 密钥，并提供连通性探测。
 * @updated 2026-12-02T23:54:00-06:00
 */
import { AppError } from '../../../shared/errors.js';
import type { AppConfig, ProviderEndpoint, VoiceSttConfig, VoiceSttTestResult } from '../../../shared/types.js';
import type { Store } from '../../store.js';
import { resolveProviderToken } from '../providers/resolver.js';
import { getStoredProviderSecret, VOICE_STT_SECRET_KEY } from '../providers/secret-store.js';

export interface VoiceTranscribeInput {
  audioBase64: string;
  mimeType: string;
  model?: string;
  language?: string;
}

export interface VoiceTranscribeResult {
  text: string;
  model: string;
  protocol: 'google-gemini' | 'openai-whisper';
}

export interface ResolvedVoiceSttTarget {
  protocol: 'google-gemini' | 'openai-whisper';
  apiKey: string;
  baseUrl: string;
  model: string;
  language?: string;
}

const DEFAULT_GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_BASE = 'https://api.openai.com/v1';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini-transcribe';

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

function inferProtocolFromProvider(provider: ProviderEndpoint): 'google-gemini' | 'openai-whisper' {
  return provider.protocol === 'google-gemini' ? 'google-gemini' : 'openai-whisper';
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
  const envModel = process.env.ATELIER_STT_MODEL?.trim();
  const language = stt.language?.trim() || undefined;

  const resolveGemini = (preferredProvider?: ProviderEndpoint): ResolvedVoiceSttTarget | null => {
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
      stt.baseUrl || provider?.baseUrl || DEFAULT_GEMINI_BASE,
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

  const resolveOpenAiWhisper = (preferredProvider?: ProviderEndpoint): ResolvedVoiceSttTarget | null => {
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
      stt.baseUrl || provider?.baseUrl || DEFAULT_OPENAI_BASE,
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

  // auto mode: linked provider first, then enabled Gemini, then enabled OpenAI-compatible, then env keys
  if (linkedProvider) {
    const inferred = inferProtocolFromProvider(linkedProvider);
    const target =
      inferred === 'google-gemini'
        ? resolveGemini(linkedProvider)
        : resolveOpenAiWhisper(linkedProvider);
    if (target) return target;
  }

  const geminiTarget = resolveGemini();
  if (geminiTarget) return geminiTarget;

  const openAiTarget = resolveOpenAiWhisper();
  if (openAiTarget) return openAiTarget;

  throw new AppError(
    'STT_UNAVAILABLE',
    '未检测到可用的语音识别服务，请在「设置 → 语音识别（STT）」中配置 Gemini 或 OpenAI 兼容（Whisper）后端。',
    400,
  );
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('ogg') || lower.includes('opus')) return 'ogg';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('flac')) return 'flac';
  return 'ogg';
}

async function transcribeWithGemini(
  target: ResolvedVoiceSttTarget,
  input: VoiceTranscribeInput,
  fetcher: typeof fetch,
): Promise<VoiceTranscribeResult> {
  const model = (input.model?.trim() || target.model).replace(/^models\//u, '');
  const endpoint = `${target.baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(target.apiKey)}`;
  const lang = input.language?.trim() || target.language;
  const prompt = lang
    ? `请准确转写这段语音为纯文本（优先语言：${lang}），保持原意，不要添加任何解释、引号或前后缀。`
    : '请准确转写这段语音为纯文本，保持原语言，不要添加任何解释、引号或前后缀。';

  const response = await fetcher(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: input.mimeType || 'audio/ogg',
                data: input.audioBase64,
              },
            },
          ],
        },
      ],
      generationConfig: { temperature: 0 },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AppError(
      'STT_FAILED',
      `Gemini 语音转写失败（HTTP ${response.status}）：${detail.slice(0, 200)}`,
      502,
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const transcript = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  if (!transcript) {
    throw new AppError('STT_EMPTY', '未能从语音中识别出有效文字，请重发或改用文字输入。', 422);
  }
  return { text: transcript, model, protocol: 'google-gemini' };
}

async function transcribeWithOpenAiWhisper(
  target: ResolvedVoiceSttTarget,
  input: VoiceTranscribeInput,
  fetcher: typeof fetch,
): Promise<VoiceTranscribeResult> {
  const model = input.model?.trim() || target.model;
  const mimeType = input.mimeType || 'audio/ogg';
  const bytes = Buffer.from(input.audioBase64, 'base64');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mimeType }), `voice.${extensionForMime(mimeType)}`);
  form.append('model', model);
  const lang = input.language?.trim() || target.language;
  if (lang) form.append('language', lang);

  const headers: Record<string, string> = {};
  if (target.apiKey) headers.Authorization = `Bearer ${target.apiKey}`;

  const response = await fetcher(`${target.baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers,
    body: form,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AppError(
      'STT_FAILED',
      `OpenAI 兼容语音转写失败（HTTP ${response.status}）：${detail.slice(0, 200)}`,
      502,
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  let transcript = '';
  if (contentType.includes('application/json')) {
    const data = (await response.json()) as { text?: string };
    transcript = (data.text ?? '').trim();
  } else {
    transcript = (await response.text()).trim();
  }
  if (!transcript) {
    throw new AppError('STT_EMPTY', '未能从语音中识别出有效文字，请重发或改用文字输入。', 422);
  }
  return { text: transcript, model, protocol: 'openai-whisper' };
}

export async function transcribeAudio(
  store: Pick<Store, 'config'>,
  input: VoiceTranscribeInput,
  fetcher: typeof fetch = fetch,
): Promise<VoiceTranscribeResult> {
  const target = resolveVoiceSttTarget(store.config());
  if (target.protocol === 'openai-whisper') {
    return await transcribeWithOpenAiWhisper(target, input, fetcher);
  }
  return await transcribeWithGemini(target, input, fetcher);
}

export async function testVoiceSttConnection(
  config: Pick<AppConfig, 'providers' | 'voiceStt'>,
  override: { voiceStt?: VoiceSttConfig; voiceSttSecret?: string | null } = {},
  fetcher: typeof fetch = fetch,
): Promise<VoiceSttTestResult> {
  const started = Date.now();
  try {
    const target = resolveVoiceSttTarget(config, {
      voiceSttOverride: override.voiceStt,
      secretOverride: override.voiceSttSecret,
    });
    if (target.protocol === 'google-gemini') {
      const probeUrl = `${target.baseUrl}/models/${encodeURIComponent(target.model)}?key=${encodeURIComponent(target.apiKey)}`;
      const res = await fetcher(probeUrl, { method: 'GET' });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        return {
          ok: false,
          protocol: target.protocol,
          model: target.model,
          latencyMs,
          message: `HTTP ${res.status}: ${detail.slice(0, 160)}`,
        };
      }
      return { ok: true, protocol: target.protocol, model: target.model, latencyMs };
    }
    const headers: Record<string, string> = {};
    if (target.apiKey) headers.Authorization = `Bearer ${target.apiKey}`;
    const res = await fetcher(`${target.baseUrl}/models`, { method: 'GET', headers });
    const latencyMs = Date.now() - started;
    if (!res.ok && res.status !== 404) {
      const detail = await res.text().catch(() => '');
      return {
        ok: false,
        protocol: target.protocol,
        model: target.model,
        latencyMs,
        message: `HTTP ${res.status}: ${detail.slice(0, 160)}`,
      };
    }
    return { ok: true, protocol: target.protocol, model: target.model, latencyMs };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
