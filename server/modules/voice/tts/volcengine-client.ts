/**
 * @file 火山方舟 Agent Plan TTS（Doubao Seed-TTS 2.0）协议适配器。
 * @implementation 默认使用 Agent Plan 专属语音路径 /api/v3/plan/tts/unidirectional（支持切回标准域或自定义地址），携带 X-Api-Key 与 X-Api-Resource-Id: seed-tts-2.0，映射倍速至 speech_rate 并流式解析连续 JSON chunk 响应直至 20000000 结束帧。
 * @updated 2026-12-15T14:20:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  VOLCENGINE_TTS_PLAN_URL,
  VOLCENGINE_TTS_RESOURCE_ID,
  VOLCENGINE_TTS_STANDARD_URL,
  type VoiceTtsGatewayMode,
  type VoiceTtsOutputFormat,
} from '#shared/providers/voice-tts.js';
import { detectAudioMimeFromBytes, wrapPcm16MonoToWav } from '../wav.js';
import { cancelQuietly } from '#shared/utils/async.js';

export interface VolcengineTtsRequest {
  apiKey: string;
  baseUrl?: string;
  gatewayMode?: VoiceTtsGatewayMode;
  model?: string;
  voice: string;
  text: string;
  speed: number;
  stylePrompt?: string;
  format?: VoiceTtsOutputFormat;
  signal?: AbortSignal;
}

export interface VolcengineTtsResponse {
  audio: Buffer;
  mimeType: string;
  model: string;
  voice: string;
}

const volcengineChunkSchema = z.looseObject({
  code: z.number(),
  message: z.string().optional(),
  data: z.string().nullable().optional(),
});

const VOLCENGINE_ERROR_HINTS: Readonly<Record<number, string>> = {
  45000010:
    'API Key 无效或与当前语音域名不匹配（Agent Plan 密钥须使用 Plan 专属路径 /api/v3/plan/tts/unidirectional）',
  55000000: '音色与资源 ID 不匹配（seed-tts-2.0 必须使用 2.0 音色，不可混用 1.0 音色）',
};

/**
 * Maps frontend playback multiplier [0.75, 2.0] to Volcengine speech_rate [-50, 100].
 * 1.0x -> 0, 0.75x -> -50, 1.5x -> 50, 2.0x -> 100.
 */
export function mapSpeedToVolcengineSpeechRate(speed: number): number {
  const clamped = Math.min(2.0, Math.max(0.75, speed));
  const raw = clamped < 1.0 ? (clamped - 1.0) * 200 : (clamped - 1.0) * 100;
  return Math.max(-50, Math.min(100, Math.round(raw)));
}

export function resolveVolcengineTtsEndpoint(
  baseUrl?: string,
  gatewayMode: VoiceTtsGatewayMode = 'plan',
): string {
  const trimmed = baseUrl?.trim().replace(/\/+$/u, '');
  if (trimmed) return trimmed;
  return gatewayMode === 'standard' ? VOLCENGINE_TTS_STANDARD_URL : VOLCENGINE_TTS_PLAN_URL;
}

/**
 * Parses concatenated JSON objects (NDJSON or back-to-back `{...}{...}`) from a chunked response stream.
 */
export function extractJsonObjects(buffer: string): { objects: string[]; remainder: string } {
  const objects: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let lastConsumed = 0;

  for (let i = 0; i < buffer.length; i += 1) {
    const ch = buffer[i];
    if (start === -1) {
      if (ch === '{') {
        start = i;
        depth = 1;
        inString = false;
        escaped = false;
      }
      continue;
    }

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        objects.push(buffer.slice(start, i + 1));
        lastConsumed = i + 1;
        start = -1;
      }
    }
  }

  return {
    objects,
    remainder: buffer.slice(lastConsumed),
  };
}

function formatVolcengineError(code: number, message?: string): string {
  const hint = VOLCENGINE_ERROR_HINTS[code];
  const detail = message?.trim();
  if (hint && detail) return `火山方舟 TTS 错误（${code}）：${detail}（${hint}）`;
  if (hint) return `火山方舟 TTS 错误（${code}）：${hint}`;
  if (detail) return `火山方舟 TTS 错误（${code}）：${detail}`;
  return `火山方舟 TTS 错误（错误码 ${code}）`;
}

export async function synthesizeWithVolcengineTts(
  request: VolcengineTtsRequest,
  fetcher: typeof fetch = fetch,
): Promise<VolcengineTtsResponse> {
  const endpoint = resolveVolcengineTtsEndpoint(request.baseUrl, request.gatewayMode);
  const resourceId = request.model?.trim() || VOLCENGINE_TTS_RESOURCE_ID;
  const speechRate = mapSpeedToVolcengineSpeechRate(request.speed);

  const outputFormat: VoiceTtsOutputFormat = request.format ?? 'mp3';
  const audioParams: Record<string, unknown> =
    outputFormat === 'wav'
      ? {
          format: 'pcm',
          sample_rate: 24000,
          speech_rate: speechRate,
        }
      : {
          format: 'mp3',
          sample_rate: 24000,
          bit_rate: 128000,
          speech_rate: speechRate,
        };

  const reqParams: Record<string, unknown> = {
    text: request.text,
    speaker: request.voice,
    audio_params: audioParams,
  };

  const redact = (msg: string) =>
    request.apiKey ? msg.split(request.apiKey).join('[REDACTED]') : msg;
  const stylePrompt = request.stylePrompt?.trim();
  if (stylePrompt) {
    reqParams.additions = JSON.stringify({
      context_texts: [stylePrompt],
    });
  }

  const response = await fetcher(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': request.apiKey,
      'X-Api-Resource-Id': resourceId,
    },
    signal: request.signal,
    body: JSON.stringify({
      req_params: reqParams,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AppError(
      'TTS_FAILED',
      `火山方舟语音合成失败（HTTP ${response.status}）：${redact(detail).slice(0, 220)}`,
      502,
    );
  }

  const audioChunks: Buffer[] = [];
  let finished = false;
  let unparsedTail = '';

  const handleJsonObject = (raw: string) => {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      throw new AppError('TTS_FAILED', '火山方舟语音合成返回了无法解析的 JSON 数据块。', 502);
    }
    const frame = volcengineChunkSchema.safeParse(parsedJson);
    if (!frame.success) {
      throw new AppError('TTS_FAILED', '火山方舟语音合成响应帧结构无效。', 502);
    }
    const { code, message, data } = frame.data;
    if (code === 20000000) {
      if (typeof data === 'string' && data.length > 0) {
        audioChunks.push(Buffer.from(data, 'base64'));
      }
      finished = true;
      return;
    }
    if (code === 0) {
      if (typeof data === 'string' && data.length > 0) {
        audioChunks.push(Buffer.from(data, 'base64'));
      }
      return;
    }
    throw new AppError('TTS_FAILED', redact(formatVolcengineError(code, message)), 502);
  };

  if (response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let carry = '';
    try {
      while (true) {
        request.signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        carry += decoder.decode(value, { stream: true });
        const { objects, remainder } = extractJsonObjects(carry);
        carry = remainder;
        for (const obj of objects) {
          handleJsonObject(obj);
          if (finished) break;
        }
        if (finished) break;
      }
      carry += decoder.decode();
      if (!finished && carry.trim()) {
        const { objects, remainder } = extractJsonObjects(carry);
        for (const obj of objects) {
          handleJsonObject(obj);
          if (finished) break;
        }
        unparsedTail = remainder.trim();
      }
    } finally {
      await cancelQuietly(reader);
    }
  } else {
    const text = await response.text();
    const { objects } = extractJsonObjects(text);
    for (const obj of objects) {
      handleJsonObject(obj);
      if (finished) break;
    }
  }

  const audio = Buffer.concat(audioChunks);
  if (audio.length === 0) {
    const suffix = unparsedTail ? `（未解析响应：${redact(unparsedTail).slice(0, 120)}）` : '';
    throw new AppError('TTS_EMPTY', `火山方舟语音合成未返回有效音频数据。${suffix}`, 502);
  }

  if (outputFormat === 'wav') {
    const detected = detectAudioMimeFromBytes(audio);
    if (detected) {
      return {
        audio,
        mimeType: detected,
        model: resourceId,
        voice: request.voice,
      };
    }
    return {
      audio: wrapPcm16MonoToWav(audio, 24000, 1),
      mimeType: 'audio/wav',
      model: resourceId,
      voice: request.voice,
    };
  }

  const detected = detectAudioMimeFromBytes(audio);
  if (!detected) {
    const lead = audio.subarray(0, 16).toString('utf8').trimStart();
    if (lead.startsWith('{') || lead.startsWith('<')) {
      throw new AppError(
        'TTS_FAILED',
        `火山方舟语音合成返回了非音频数据：${redact(lead).slice(0, 120)}`,
        502,
      );
    }
  }

  return {
    audio,
    mimeType: detected ?? 'audio/mpeg',
    model: resourceId,
    voice: request.voice,
  };
}
