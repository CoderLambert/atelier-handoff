/**
 * @file OpenAI 兼容语音网关的音色能力发现、音色设计与预设管理客户端。
 * @implementation 调用 /models、/voices、/health、/voices/design 及 /presets 管理端点，支持本地双模型音色工作台联动。
 * @updated 2026-12-26T13:25:00Z
 */
import { z } from 'zod';
import type {
  VoiceTtsDesignResult,
  VoiceTtsDiscoveryModel,
  VoiceTtsDiscoveryResult,
  VoiceTtsDiscoveryVoice,
  VoiceTtsPresetActionResult,
  VoiceTtsPresetAudioResult,
} from '#shared/providers/voice-tts.js';
import { detectAudioMimeFromBytes } from '../wav.js';
import {
  buildOpenAiTtsAuthHeaders,
  buildOpenAiTtsBaseUrl,
  extractOpenAiTtsErrorMessage,
} from './openai-client.js';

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

function redactApiKey(msg: string, apiKey?: string): string {
  const trimmed = apiKey?.trim();
  return trimmed ? msg.split(trimmed).join('[REDACTED]') : msg;
}

async function readRedactedError(resp: Response, apiKey?: string): Promise<string> {
  const text = await resp.text().catch(() => '');
  return redactApiKey(extractOpenAiTtsErrorMessage(text, resp.status), apiKey);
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
  const headers = buildOpenAiTtsAuthHeaders(options.apiKey);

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
        message: redactApiKey(
          extractOpenAiTtsErrorMessage(text, modelsResp.status),
          options.apiKey,
        ),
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
      message: redactApiKey(msg, options.apiKey),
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
  try {
    const resp = await fetcher(`${base}/voices/design`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildOpenAiTtsAuthHeaders(options.apiKey),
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
        message: redactApiKey(extractOpenAiTtsErrorMessage(errText, resp.status), options.apiKey),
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
      message: redactApiKey(msg, options.apiKey),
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
  try {
    const resp = await fetcher(`${base}/presets/${encodeURIComponent(options.name)}/from-audio`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildOpenAiTtsAuthHeaders(options.apiKey),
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
      return { ok: false, message: await readRedactedError(resp, options.apiKey) };
    }
    const data = (await resp.json().catch(() => ({}))) as { preset?: { name?: string } };
    return {
      ok: true,
      presetName: data.preset?.name ?? options.name,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, message: redactApiKey(msg, options.apiKey) };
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
  try {
    const resp = await fetcher(`${base}/presets/${encodeURIComponent(options.name)}/audio`, {
      method: 'GET',
      headers: buildOpenAiTtsAuthHeaders(options.apiKey),
      signal: options.signal,
    });
    if (!resp.ok) {
      return { ok: false, message: await readRedactedError(resp, options.apiKey) };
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
    return { ok: false, message: redactApiKey(msg, options.apiKey) };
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
  try {
    const resp = await fetcher(`${base}/presets/${encodeURIComponent(options.name)}`, {
      method: 'DELETE',
      headers: buildOpenAiTtsAuthHeaders(options.apiKey),
      signal: options.signal,
    });
    if (!resp.ok) {
      return { ok: false, message: await readRedactedError(resp, options.apiKey) };
    }
    return { ok: true, presetName: options.name };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, message: redactApiKey(msg, options.apiKey) };
  }
}
