/**
 * @file 通用多协议语音播报（TTS）合成与试听连通性测试编排。
 * @implementation 依据解析出的 TTS 目标分派至 Gemini、火山方舟或 OpenAI 兼容客户端执行合成，并提供带密钥脱敏的试听连通性测试。
 * @updated 2026-12-26T13:25:00Z
 */
import type {
  AppConfig,
  VoiceTtsConfig,
  VoiceTtsEngine,
  VoiceTtsSynthesizeRequest,
  VoiceTtsTestResult,
} from '#shared/types.js';
import type { VoiceTtsOutputFormat } from '#shared/providers/voice-tts.js';
import type { Store } from '#server/store.js';
import { synthesizeWithGeminiTts } from './gemini-client.js';
import { synthesizeWithOpenAiTts } from './openai-client.js';
import { resolveVoiceTtsTarget, type ResolvedVoiceTtsTarget } from './target-resolver.js';
import { synthesizeWithVolcengineTts } from './volcengine-client.js';

export interface VoiceSynthesizeResult {
  audio: Buffer;
  mimeType: string;
  engine: VoiceTtsEngine;
  model: string;
  voice: string;
}

const DEFAULT_SAMPLE_TEXT_ZH = '你好，这是语音播报试听测试。';
const DEFAULT_SAMPLE_TEXT_EN = 'Hello, this is a voice playback test.';

async function dispatchSynthesis(
  target: ResolvedVoiceTtsTarget,
  text: string,
  signal: AbortSignal,
  fetcher: typeof fetch,
  format?: VoiceTtsOutputFormat,
): Promise<VoiceSynthesizeResult> {
  if (target.engine === 'volcengine-agent-plan') {
    const result = await synthesizeWithVolcengineTts(
      {
        apiKey: target.apiKey,
        baseUrl: target.baseUrl,
        gatewayMode: target.gatewayMode,
        model: target.model,
        voice: target.voice,
        text,
        speed: target.speed,
        stylePrompt: target.stylePrompt,
        format,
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

  if (target.engine === 'openai-compatible') {
    const result = await synthesizeWithOpenAiTts(
      {
        apiKey: target.apiKey,
        baseUrl: target.baseUrl,
        model: target.model,
        voice: target.voice,
        text,
        speed: target.speed,
        stylePrompt: target.stylePrompt,
        language: target.language,
        format,
        signal,
      },
      fetcher,
    );
    return {
      audio: result.audio,
      mimeType: result.mimeType,
      engine: 'openai-compatible',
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
      text,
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

export async function synthesizeSpeech(
  store: Pick<Store, 'config'>,
  input: VoiceTtsSynthesizeRequest,
  options: { signal?: AbortSignal; fetcher?: typeof fetch } = {},
): Promise<VoiceSynthesizeResult> {
  const fetcher = options.fetcher ?? fetch;
  const target = resolveVoiceTtsTarget(store.config(), { requestOverride: input });
  const timeoutMs = target.engine === 'openai-compatible' ? 120_000 : 30_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  return await dispatchSynthesis(target, input.text, signal, fetcher, input.format);
}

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
    const signal = AbortSignal.timeout(target.engine === 'openai-compatible' ? 60_000 : 20_000);
    const result = await dispatchSynthesis(target, sampleText, signal, fetcher);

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
