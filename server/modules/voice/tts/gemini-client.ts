/**
 * @file Google Gemini API 语音合成（TTS）协议适配器。
 * @implementation 调用 {baseUrl}/v1beta/models/{model}:generateContent 并携带 x-goog-api-key，解析 AUDIO inlineData 并在返回裸 audio/L16 PCM 时自动封装标准 44 字节 RIFF WAV 头。
 * @updated 2026-12-15T14:20:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  detectAudioMimeFromBytes,
  isRawPcmMimeType,
  parseL16Channels,
  parseL16SampleRate,
  wrapPcm16MonoToWav,
} from '../wav.js';

export interface GeminiTtsRequest {
  apiKey: string;
  baseUrl: string;
  model: string;
  voice: string;
  text: string;
  language?: string;
  stylePrompt?: string;
  signal?: AbortSignal;
}

export interface GeminiTtsResponse {
  audio: Buffer;
  mimeType: string;
  model: string;
  voice: string;
}

const geminiTtsPayloadSchema = z.looseObject({
  candidates: z
    .array(
      z.looseObject({
        content: z
          .looseObject({
            parts: z
              .array(
                z.looseObject({
                  inlineData: z
                    .looseObject({
                      mimeType: z.string().optional(),
                      data: z.string().optional(),
                    })
                    .optional(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  error: z
    .looseObject({
      code: z.number().optional(),
      message: z.string().optional(),
      status: z.string().optional(),
    })
    .optional(),
});

export function buildGeminiTtsEndpoint(baseUrl: string, model: string): string {
  const cleanBase = baseUrl.replace(/\/+$/u, '');
  const cleanModel = model.replace(/^models\//u, '');
  const prefix = /\/v1beta$/iu.test(cleanBase) ? cleanBase : `${cleanBase}/v1beta`;
  return `${prefix}/models/${encodeURIComponent(cleanModel)}:generateContent`;
}

export async function synthesizeWithGeminiTts(
  request: GeminiTtsRequest,
  fetcher: typeof fetch = fetch,
): Promise<GeminiTtsResponse> {
  const cleanModel = request.model.replace(/^models\//u, '');
  const endpoint = buildGeminiTtsEndpoint(request.baseUrl, cleanModel);
  const stylePrompt = request.stylePrompt?.trim();
  const redact = (msg: string) =>
    request.apiKey ? msg.split(request.apiKey).join('[REDACTED]') : msg;

  const speechConfig: Record<string, unknown> = {
    voiceConfig: {
      prebuiltVoiceConfig: {
        voiceName: request.voice,
      },
    },
  };
  if (request.language?.trim()) {
    speechConfig.languageCode = request.language.trim();
  }

  const generationConfig: Record<string, unknown> = {
    responseModalities: ['AUDIO'],
    speechConfig,
  };
  if (stylePrompt) {
    generationConfig.speech_metadata = { style: stylePrompt };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (request.apiKey) {
    headers['x-goog-api-key'] = request.apiKey;
  }

  const response = await fetcher(endpoint, {
    method: 'POST',
    headers,
    signal: request.signal,
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: request.text }],
        },
      ],
      generationConfig,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AppError(
      'TTS_FAILED',
      `Gemini 语音合成失败（HTTP ${response.status}）：${redact(detail).slice(0, 220)}`,
      502,
    );
  }

  const rawJson: unknown = await response.json();
  const parsed = geminiTtsPayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new AppError('TTS_FAILED', 'Gemini 语音合成响应格式无效。', 502);
  }
  if (parsed.data.error?.message) {
    throw new AppError(
      'TTS_FAILED',
      `Gemini 语音合成错误：${redact(parsed.data.error.message).slice(0, 220)}`,
      502,
    );
  }

  const parts = parsed.data.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((part) => Boolean(part.inlineData?.data));
  const inlineData = audioPart?.inlineData;
  if (!inlineData?.data) {
    throw new AppError('TTS_EMPTY', 'Gemini 语音合成未返回音频数据。', 502);
  }

  const rawMime = inlineData.mimeType?.trim() || 'audio/L16;rate=24000';
  const rawBuffer = Buffer.from(inlineData.data, 'base64');
  if (rawBuffer.length === 0) {
    throw new AppError('TTS_EMPTY', 'Gemini 语音合成返回了空音频块。', 502);
  }

  const detectedMime = detectAudioMimeFromBytes(rawBuffer);
  if (detectedMime) {
    return {
      audio: rawBuffer,
      mimeType: detectedMime,
      model: cleanModel,
      voice: request.voice,
    };
  }

  const normalizedMime = rawMime.split(';')[0]?.trim().toLowerCase() || 'audio/wav';
  if (
    isRawPcmMimeType(rawMime) ||
    normalizedMime === 'audio/wav' ||
    normalizedMime === 'application/octet-stream'
  ) {
    const sampleRate = parseL16SampleRate(rawMime);
    const channels = parseL16Channels(rawMime);
    return {
      audio: wrapPcm16MonoToWav(rawBuffer, sampleRate, channels),
      mimeType: 'audio/wav',
      model: cleanModel,
      voice: request.voice,
    };
  }

  return {
    audio: rawBuffer,
    mimeType: normalizedMime,
    model: cleanModel,
    voice: request.voice,
  };
}
