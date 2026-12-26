/**
 * @file OpenAI 兼容语音合成（TTS）、音色发现与角色音色工作台协议适配器。
 * @implementation 调用 {baseUrl}/audio/speech、/models、/voices、/voices/design 及 /presets 管理接口，支持本地网关双模型联动（Qwen3-TTS 音色设计 → IndexTTS 预设）。
 * @updated 2026-12-15T23:45:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL,
  type VoiceTtsDesignResult,
  type VoiceTtsDiscoveryModel,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsDiscoveryVoice,
  type VoiceTtsOutputFormat,
  type VoiceTtsPresetActionResult,
  type VoiceTtsPresetAudioResult,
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

const openAiModelsSchema = z.looseObject({
  data: z
    .array(
      z.looseObject({
        id: z.string(),
        available: z.boolean().optional(),
      }),
    )
    .optional(),
});

const openAiVoiceItemSchema = z.looseObject({
  voice_id: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  engine: z.string().optional(),
  description: z.string().optional(),
  language: z.string().optional(),
});

const openAiVoicesSchema = z.looseObject({
  voices: z.array(openAiVoiceItemSchema).optional(),
  data: z.array(openAiVoiceItemSchema).optional(),
});

const gatewayHealthSchema = z.looseObject({
  backends: z
    .looseObject({
      indextts: z.looseObject({ online: z.boolean(), presets: z.number().optional() }).optional(),
      qwen3_tts: z
        .looseObject({ online: z.boolean(), templates: z.number().optional() })
        .optional(),
      cosyvoice: z.looseObject({ online: z.boolean() }).optional(),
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

function buildAuthHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = apiKey?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function extractErrorMessage(rawText: string, status: number): string {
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
        ...buildAuthHeaders(request.apiKey),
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
      `OpenAI 兼容语音合成失败（HTTP ${response.status}）：${redact(extractErrorMessage(errBody, response.status))}`,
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

export async function discoverOpenAiTtsCapabilities(
  options: {
    baseUrl?: string;
    apiKey?: string;
    signal?: AbortSignal;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsDiscoveryResult> {
  const base = buildOpenAiTtsBaseUrl(options.baseUrl);
  const headers = buildAuthHeaders(options.apiKey);
  const redact = (msg: string) =>
    options.apiKey?.trim() ? msg.split(options.apiKey.trim()).join('[REDACTED]') : msg;

  try {
    let healthUrl = '';
    try {
      healthUrl = `${new URL(base).origin}/health`;
    } catch {
      healthUrl = '';
    }
    const [modelsResp, voicesResp, healthResp] = await Promise.all([
      fetcher(`${base}/models`, { method: 'GET', headers, signal: options.signal }),
      fetcher(`${base}/voices`, { method: 'GET', headers, signal: options.signal }).catch(
        () => null,
      ),
      healthUrl
        ? fetcher(healthUrl, { method: 'GET', headers, signal: options.signal }).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!modelsResp.ok && (!voicesResp || !voicesResp.ok)) {
      const text = await modelsResp.text().catch(() => '');
      return {
        ok: false,
        models: [],
        voices: [],
        message: redact(extractErrorMessage(text, modelsResp.status)),
      };
    }

    const models: VoiceTtsDiscoveryModel[] = [];
    if (modelsResp.ok) {
      const rawModels = openAiModelsSchema.safeParse(await modelsResp.json().catch(() => ({})));
      if (rawModels.success && rawModels.data.data) {
        for (const item of rawModels.data.data) {
          models.push({
            id: item.id,
            ...(item.available !== undefined ? { available: item.available } : {}),
          });
        }
      }
    }

    const voices: VoiceTtsDiscoveryVoice[] = [];
    if (voicesResp && voicesResp.ok) {
      const rawVoices = openAiVoicesSchema.safeParse(await voicesResp.json().catch(() => ({})));
      if (rawVoices.success) {
        const list = rawVoices.data.voices ?? rawVoices.data.data ?? [];
        for (const item of list) {
          const id = (item.id || item.voice_id || '').trim();
          if (!id) continue;
          voices.push({
            id,
            name: (item.name || id).trim(),
            ...(item.engine ? { engine: item.engine } : {}),
            ...(item.description ? { description: item.description } : {}),
            ...(item.language ? { language: item.language } : {}),
          });
        }
      }
    }

    let backends: VoiceTtsDiscoveryResult['backends'];
    let gpu: VoiceTtsDiscoveryResult['gpu'];
    if (healthResp && healthResp.ok) {
      const parsedHealth = gatewayHealthSchema.safeParse(await healthResp.json().catch(() => ({})));
      if (parsedHealth.success) {
        backends = parsedHealth.data.backends;
        gpu = parsedHealth.data.gpu;
      }
    }

    return {
      ok: true,
      models,
      voices,
      ...(backends ? { backends } : {}),
      ...(gpu ? { gpu } : {}),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      models: [],
      voices: [],
      message: redact(msg),
    };
  }
}

export async function designOpenAiTtsVoice(
  options: {
    baseUrl?: string;
    apiKey?: string;
    text: string;
    instructions: string;
    language?: string;
    seed?: number;
    saveAsPreset?: string;
    emoMode?: number;
    emoText?: string;
    signal?: AbortSignal;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsDesignResult> {
  const started = Date.now();
  const base = buildOpenAiTtsBaseUrl(options.baseUrl);
  const redact = (msg: string) =>
    options.apiKey?.trim() ? msg.split(options.apiKey.trim()).join('[REDACTED]') : msg;
  try {
    const resp = await fetcher(`${base}/voices/design`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(options.apiKey),
      },
      signal: options.signal,
      body: JSON.stringify({
        text: options.text,
        instructions: options.instructions,
        language: options.language || 'Chinese',
        seed: options.seed ?? -1,
        response_format: 'wav',
        ...(options.saveAsPreset?.trim() ? { save_as_preset: options.saveAsPreset.trim() } : {}),
        ...(options.emoMode !== undefined ? { emo_mode: options.emoMode } : {}),
        ...(options.emoText !== undefined ? { emo_text: options.emoText } : {}),
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: redact(extractErrorMessage(errText, resp.status)),
      };
    }
    const audio = Buffer.from(await resp.arrayBuffer());
    if (audio.length === 0) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: '音色设计服务未返回有效音频数据。',
      };
    }
    const savedHeader = resp.headers.get('x-voice-saved-preset') || '';
    const savedPreset = savedHeader ? decodeURIComponent(savedHeader) : undefined;
    return {
      ok: true,
      latencyMs: Date.now() - started,
      audioBase64: audio.toString('base64'),
      mimeType: detectAudioMimeFromBytes(audio) ?? 'audio/wav',
      ...(savedPreset ? { savedPreset } : {}),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: redact(msg),
    };
  }
}

export async function saveOpenAiTtsPresetFromAudio(
  options: {
    baseUrl?: string;
    apiKey?: string;
    name: string;
    audioBase64: string;
    emoMode?: number;
    emoText?: string;
    emoWeight?: number;
    signal?: AbortSignal;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsPresetActionResult> {
  const base = buildOpenAiTtsBaseUrl(options.baseUrl);
  const redact = (msg: string) =>
    options.apiKey?.trim() ? msg.split(options.apiKey.trim()).join('[REDACTED]') : msg;
  try {
    const resp = await fetcher(`${base}/presets/${encodeURIComponent(options.name)}/from-audio`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(options.apiKey),
      },
      signal: options.signal,
      body: JSON.stringify({
        audio_base64: options.audioBase64,
        emo_mode: options.emoMode ?? 0,
        emo_text: options.emoText ?? '',
        emo_weight: options.emoWeight ?? 0.65,
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        message: redact(extractErrorMessage(errText, resp.status)),
      };
    }
    const data = (await resp.json().catch(() => ({}))) as { preset?: { name?: string } };
    return {
      ok: true,
      presetName: data.preset?.name ?? options.name,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, message: redact(msg) };
  }
}

export async function fetchOpenAiTtsPresetAudio(
  options: {
    baseUrl?: string;
    apiKey?: string;
    name: string;
    signal?: AbortSignal;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsPresetAudioResult> {
  const base = buildOpenAiTtsBaseUrl(options.baseUrl);
  const redact = (msg: string) =>
    options.apiKey?.trim() ? msg.split(options.apiKey.trim()).join('[REDACTED]') : msg;
  try {
    const resp = await fetcher(`${base}/presets/${encodeURIComponent(options.name)}/audio`, {
      method: 'GET',
      headers: buildAuthHeaders(options.apiKey),
      signal: options.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        message: redact(extractErrorMessage(errText, resp.status)),
      };
    }
    const audio = Buffer.from(await resp.arrayBuffer());
    return {
      ok: true,
      presetName: options.name,
      audioBase64: audio.toString('base64'),
      mimeType: detectAudioMimeFromBytes(audio) ?? 'audio/wav',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, message: redact(msg) };
  }
}

export async function deleteOpenAiTtsPreset(
  options: {
    baseUrl?: string;
    apiKey?: string;
    name: string;
    signal?: AbortSignal;
  },
  fetcher: typeof fetch = fetch,
): Promise<VoiceTtsPresetActionResult> {
  const base = buildOpenAiTtsBaseUrl(options.baseUrl);
  const redact = (msg: string) =>
    options.apiKey?.trim() ? msg.split(options.apiKey.trim()).join('[REDACTED]') : msg;
  try {
    const resp = await fetcher(`${base}/presets/${encodeURIComponent(options.name)}`, {
      method: 'DELETE',
      headers: buildAuthHeaders(options.apiKey),
      signal: options.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        message: redact(extractErrorMessage(errText, resp.status)),
      };
    }
    return { ok: true, presetName: options.name };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, message: redact(msg) };
  }
}
