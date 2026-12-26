/**
 * @file OpenAI 兼容语音合成（TTS）HTTP 客户端与通用请求辅助。
 * @implementation 标准化 baseUrl、鉴权头与错误解析，并调用 {baseUrl}/audio/speech 执行合成与 PCM→WAV 封装。
 * @updated 2026-12-26T13:25:00Z
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL,
  type VoiceTtsOutputFormat,
} from '#shared/providers/voice-tts.js';
import { detectAudioMimeFromBytes, isRawPcmMimeType, wrapPcm16MonoToWav } from '../wav.js';

export interface OpenAiTtsRequest {
  apiKey?: string;
  baseUrl?: string;
  model: string;
  voice: string;
  text: string;
  speed: number;
  stylePrompt?: string;
  language?: string;
  format?: VoiceTtsOutputFormat;
  signal?: AbortSignal;
}

export interface OpenAiTtsResponse {
  audio: Buffer;
  mimeType: string;
  model: string;
  voice: string;
}

const openAiErrorSchema = z.looseObject({
  error: z
    .union([
      z.string(),
      z.looseObject({
        message: z.string().optional(),
      }),
    ])
    .optional(),
  detail: z.string().optional(),
  message: z.string().optional(),
});

export function buildOpenAiTtsBaseUrl(rawUrl?: string): string {
  const trimmed = rawUrl?.trim();
  const base = trimmed ? trimmed.replace(/\/+$/u, '') : OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL;
  const withoutSpeech = base.replace(/\/audio\/speech$/iu, '');
  try {
    const parsed = new URL(withoutSpeech);
    if (parsed.pathname === '' || parsed.pathname === '/') {
      parsed.pathname = '/v1';
      return parsed.toString().replace(/\/+$/u, '');
    }
  } catch {
    // Keep non-URL test strings untouched except trailing slash stripping.
  }
  return withoutSpeech.replace(/\/+$/u, '');
}

export function buildOpenAiTtsAuthHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = apiKey?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function extractOpenAiTtsErrorMessage(rawText: string, status: number): string {
  const trimmed = rawText.trim();
  if (!trimmed) return `HTTP ${status}`;
  try {
    const parsed = openAiErrorSchema.safeParse(JSON.parse(trimmed));
    if (parsed.success) {
      const err = parsed.data.error;
      if (typeof err === 'string' && err.trim()) return err.trim();
      if (err && typeof err === 'object' && err.message?.trim()) return err.message.trim();
      if (parsed.data.detail?.trim()) return parsed.data.detail.trim();
      if (parsed.data.message?.trim()) return parsed.data.message.trim();
    }
  } catch {
    // Fall back to plain text slice.
  }
  return trimmed.slice(0, 220);
}

export async function synthesizeWithOpenAiTts(
  request: OpenAiTtsRequest,
  fetcher: typeof fetch = fetch,
): Promise<OpenAiTtsResponse> {
  const base = buildOpenAiTtsBaseUrl(request.baseUrl);
  const endpoint = `${base}/audio/speech`;
  const redact = (msg: string) =>
    request.apiKey?.trim() ? msg.split(request.apiKey.trim()).join('[REDACTED]') : msg;

  const outputFormat: VoiceTtsOutputFormat = request.format ?? 'mp3';
  const payload: Record<string, unknown> = {
    model: request.model,
    input: request.text,
    voice: request.voice,
    response_format: outputFormat,
    speed: Math.min(2.0, Math.max(0.5, request.speed)),
  };
  if (request.stylePrompt?.trim()) {
    payload.instructions = request.stylePrompt.trim();
  }
  if (request.language?.trim()) {
    payload.language = request.language.trim();
  }

  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildOpenAiTtsAuthHeaders(request.apiKey),
      },
      signal: request.signal,
      body: JSON.stringify(payload),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new AppError(
      'TTS_UNAVAILABLE',
      `无法连接 OpenAI 兼容语音服务（${base}）：${redact(msg)}`,
      502,
    );
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new AppError(
      'TTS_FAILED',
      `OpenAI 兼容语音合成失败（HTTP ${response.status}）：${redact(extractOpenAiTtsErrorMessage(errBody, response.status))}`,
      response.status >= 500 ? 502 : response.status,
    );
  }

  const audio = Buffer.from(await response.arrayBuffer());
  if (audio.length === 0) {
    throw new AppError('TTS_EMPTY', 'OpenAI 兼容语音服务未返回有效音频数据。', 502);
  }

  const headerMime = (response.headers.get('content-type') ?? '')
    .split(';')[0]
    ?.trim()
    .toLowerCase();
  if (headerMime && isRawPcmMimeType(headerMime)) {
    return {
      audio: wrapPcm16MonoToWav(audio, 24000, 1),
      mimeType: 'audio/wav',
      model: request.model,
      voice: request.voice,
    };
  }

  const detected = detectAudioMimeFromBytes(audio);
  if (!detected && (!headerMime || !headerMime.startsWith('audio/'))) {
    const lead = audio.subarray(0, 64).toString('utf8').trimStart();
    if (lead.startsWith('{') || lead.startsWith('<')) {
      throw new AppError('TTS_FAILED', `OpenAI 兼容语音服务返回了非音频数据：${redact(lead)}`, 502);
    }
  }

  const fallbackMime = outputFormat === 'wav' ? 'audio/wav' : 'audio/mpeg';
  return {
    audio,
    mimeType: detected ?? (headerMime?.startsWith('audio/') ? headerMime : fallbackMime),
    model: request.model,
    voice: request.voice,
  };
}
