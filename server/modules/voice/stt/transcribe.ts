/**
 * @file 执行多协议语音转文字（STT）调用与连通性探测。
 * @implementation 依据解析出的目标协议分别调用 Google Gemini generateContent（x-goog-api-key 请求头）或 OpenAI Whisper /audio/transcriptions，并在错误与连通性探活中执行密钥脱敏与超时保护。
 * @updated 2026-12-26T16:10:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { VoiceTranscribeResult } from '#shared/voice.js';
import type { AppConfig, VoiceSttConfig, VoiceSttTestResult } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { resolveVoiceSttTarget, type ResolvedVoiceSttTarget } from './target-resolver.js';

export interface VoiceTranscribeInput {
  audioBase64: string;
  mimeType: string;
  model?: string;
  language?: string;
}

export type { VoiceTranscribeResult } from '#shared/voice.js';

const PROBE_TIMEOUT_MS = 15_000;

function redactSecrets(message: string, secrets: ReadonlyArray<string | null | undefined>): string {
  let out = message;
  for (const raw of secrets) {
    const token = raw?.trim();
    if (!token) continue;
    out = out.split(token).join('[REDACTED]');
    const encoded = encodeURIComponent(token);
    if (encoded !== token) {
      out = out.split(encoded).join('[REDACTED]');
    }
  }
  return out;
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
  const endpoint = `${target.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
  const lang = input.language?.trim() || target.language;
  const prompt = lang
    ? `请准确转写这段语音为纯文本（优先语言：${lang}），保持原意，不要添加任何解释、引号或前后缀。`
    : '请准确转写这段语音为纯文本，保持原语言，不要添加任何解释、引号或前后缀。';

  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': target.apiKey,
      },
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
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    throw new AppError(
      'STT_FAILED',
      `Gemini 语音转写请求失败：${redactSecrets(rawMsg, [target.apiKey])}`,
      502,
    );
  }

  if (!response.ok) {
    const detail = redactSecrets(await response.text().catch(() => ''), [target.apiKey]);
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

  let response: Response;
  try {
    response = await fetcher(`${target.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers,
      body: form,
    });
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    throw new AppError(
      'STT_FAILED',
      `OpenAI 兼容语音转写请求失败：${redactSecrets(rawMsg, [target.apiKey])}`,
      502,
    );
  }

  if (!response.ok) {
    const detail = redactSecrets(await response.text().catch(() => ''), [target.apiKey]);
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
  let resolvedApiKey: string | undefined;
  const redact = (text: string): string =>
    redactSecrets(text, [override.voiceSttSecret, resolvedApiKey]);
  try {
    const target = resolveVoiceSttTarget(config, {
      voiceSttOverride: override.voiceStt,
      secretOverride: override.voiceSttSecret,
    });
    resolvedApiKey = target.apiKey;
    if (target.protocol === 'google-gemini') {
      const probeUrl = `${target.baseUrl}/models/${encodeURIComponent(target.model)}`;
      const res = await fetcher(probeUrl, {
        method: 'GET',
        headers: { 'x-goog-api-key': target.apiKey },
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const detail = redact(await res.text().catch(() => ''));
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
    const res = await fetcher(`${target.baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok && res.status !== 404) {
      const detail = redact(await res.text().catch(() => ''));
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
      message: redact(error instanceof Error ? error.message : String(error)),
    };
  }
}
