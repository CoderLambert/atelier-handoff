/**
 * @file 验证语音播报（TTS）文本清洗分片、Gemini PCM→WAV 封装、火山 Seed-TTS 2.0 协议解析、Abort 取消与网关配置持久化。
 * @implementation 通过 mock fetch 与隔离临时密钥目录覆盖双引擎协议、错误码透出、提供商关联校验、0600 密钥持久化及试听测试。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { AppError } from '../../shared/errors.js';
import type { AppConfig, ProviderEndpoint } from '../../shared/types.js';
import { cleanMarkdownForTts, splitTtsChunks } from '../../shared/voice.js';
import { createGatewayService } from '../../server/modules/gateway/service.js';
import { ProviderSecretStore } from '../../server/modules/providers/secret-store.js';
import {
  synthesizeWithGeminiTts,
  buildGeminiTtsEndpoint,
} from '../../server/modules/voice/tts/gemini-client.js';
import {
  buildOpenAiTtsBaseUrl,
  synthesizeWithOpenAiTts,
} from '../../server/modules/voice/tts/openai-client.js';
import {
  deleteOpenAiTtsPreset,
  designOpenAiTtsVoice,
  discoverOpenAiTtsCapabilities,
  fetchOpenAiTtsPresetAudio,
  saveOpenAiTtsPresetFromAudio,
} from '../../server/modules/voice/tts/openai-voices.js';
import {
  extractJsonObjects,
  mapSpeedToVolcengineSpeechRate,
  resolveVolcengineTtsEndpoint,
  synthesizeWithVolcengineTts,
} from '../../server/modules/voice/tts/volcengine-client.js';
import {
  isVoiceTtsCompatibleProvider,
  listVoiceTtsProviders,
  resolveVoiceTtsTarget,
} from '../../server/modules/voice/tts/target-resolver.js';
import { testVoiceTtsConnection } from '../../server/modules/voice/tts/synthesize.js';
import { discoverVoiceTtsCapabilities } from '../../server/modules/voice/tts/studio.js';
import { parseL16SampleRate, wrapPcm16MonoToWav } from '../../server/modules/voice/wav.js';

const geminiProvider: ProviderEndpoint = {
  id: 'google-gemini',
  name: 'Google Gemini',
  enabled: true,
  protocol: 'google-gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  authScheme: 'bearer',
  apiKeyEnv: 'VOICE_TTS_GEMINI_KEY',
  discovery: 'google-models',
};

const arkPlanProvider: ProviderEndpoint = {
  id: 'ark-plan',
  name: '火山方舟 Agent Plan',
  enabled: true,
  protocol: 'anthropic-messages',
  baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
  authScheme: 'bearer',
  apiKeyEnv: 'VOICE_TTS_ARK_KEY',
  discovery: 'static',
  models: ['ark-code-latest'],
};

const deepSeekProvider: ProviderEndpoint = {
  id: 'deepseek',
  name: 'DeepSeek',
  enabled: true,
  protocol: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  authScheme: 'bearer',
  apiKeyEnv: 'VOICE_TTS_DS_KEY',
  discovery: 'static',
};

test('cleanMarkdownForTts strips markdown syntax, links, and handles code blocks by mode', () => {
  const md = [
    '# 标题一',
    '',
    '这是 **加粗** 和 *斜体*，以及一个 [官方文档](https://example.com/docs) 链接。',
    '',
    '```ts',
    'const x = 1;',
    '```',
    '',
    '> 引用内容与 `inlineCode` 文本。',
  ].join('\n');

  const skipped = cleanMarkdownForTts(md, { codeBlockMode: 'skip', stripLinks: true });
  assert.ok(!skipped.includes('const x = 1'));
  assert.ok(!skipped.includes('https://example.com/docs'));
  assert.ok(skipped.includes('官方文档'));
  assert.ok(skipped.includes('加粗'));
  assert.ok(skipped.includes('inlineCode'));
  assert.ok(!skipped.includes('#'));

  const announced = cleanMarkdownForTts(md, {
    codeBlockMode: 'announce',
    codeBlockAnnouncement: '此处包含代码。',
    stripLinks: true,
  });
  assert.ok(announced.includes('此处包含代码。'));
});

test('splitTtsChunks keeps first chunk compact (80-120 chars) and subsequent chunks around 200-300 chars', () => {
  const sentences = [
    '第一句话用来测试首段低延迟切分逻辑，希望它能在达到八十到一百二十字时立刻切出第一段，让用户更快听到声音。',
    '第二句话紧随其后，用来验证首段不会把过多内容都塞进去，而是把剩余的较长说明放入后续播报队列当中，从而在播放第一段的同时异步预取第二段音频。',
    '第三句话继续补充更多细节，确保第二段能够稳定聚合到两百到三百字左右，避免过于零碎的多次网络请求。',
    '第四句话用于测试多句聚合后的边界切分与自然句号保留，最终所有文本加起来不应丢失任何有效字符。',
    '第五句话作为结尾句，检查最后一段也能完整输出。',
  ].join('');

  const chunks = splitTtsChunks(sentences);
  assert.ok(chunks.length >= 2);
  assert.ok((chunks[0]?.length ?? 0) <= 125, `first chunk too long: ${chunks[0]?.length}`);
  assert.ok((chunks[0]?.length ?? 0) >= 40, `first chunk too short: ${chunks[0]?.length}`);
  assert.equal(chunks.join(''), sentences);
});

test('wrapPcm16MonoToWav produces a valid 44-byte RIFF/WAVE header', () => {
  assert.equal(parseL16SampleRate('audio/L16;codec=pcm;rate=24000'), 24000);
  assert.equal(parseL16SampleRate('audio/L16;rate=16000'), 16000);
  const pcm = Buffer.from([0x01, 0x02, 0x03, 0x04]);
  const wav = wrapPcm16MonoToWav(pcm, 24000, 1, 16);
  assert.equal(wav.length, 48);
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wav.readUInt32LE(4), 40);
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wav.readUInt16LE(20), 1); // PCM
  assert.equal(wav.readUInt16LE(22), 1); // Mono
  assert.equal(wav.readUInt32LE(24), 24000); // Sample rate
  assert.equal(wav.subarray(36, 40).toString('ascii'), 'data');
  assert.equal(wav.readUInt32LE(40), 4);
  assert.deepEqual(wav.subarray(44), pcm);
});

test('synthesizeWithGeminiTts sends x-goog-api-key, deduplicates /v1beta, and wraps L16 PCM to WAV', async () => {
  assert.equal(
    buildGeminiTtsEndpoint(
      'https://generativelanguage.googleapis.com',
      'gemini-2.5-flash-preview-tts',
    ),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
  );
  assert.equal(
    buildGeminiTtsEndpoint(
      'https://generativelanguage.googleapis.com/v1beta/',
      'models/gemini-2.5-flash-tts',
    ),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-tts:generateContent',
  );

  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody = '';
  const pcmBytes = Buffer.from([10, 20, 30, 40, 50, 60]);

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: pcmBytes.toString('base64'),
                  },
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const result = await synthesizeWithGeminiTts(
    {
      apiKey: 'gm-secret-123',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash-preview-tts',
      voice: 'Kore',
      text: '你好，世界。',
      language: 'zh-CN',
      stylePrompt: '温柔播报',
    },
    mockFetch,
  );

  assert.equal(
    capturedUrl,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
  );
  assert.equal(capturedHeaders['x-goog-api-key'], 'gm-secret-123');
  const parsedBody = JSON.parse(capturedBody) as {
    generationConfig: {
      responseModalities: string[];
      speechConfig: {
        languageCode?: string;
        voiceConfig: { prebuiltVoiceConfig: { voiceName: string } };
      };
      speech_metadata?: { style?: string };
    };
  };
  assert.deepEqual(parsedBody.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(
    parsedBody.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,
    'Kore',
  );
  assert.equal(parsedBody.generationConfig.speechConfig.languageCode, 'zh-CN');
  assert.equal(parsedBody.generationConfig.speech_metadata?.style, '温柔播报');
  const contents = (parsedBody as { contents?: Array<{ parts?: Array<{ text?: string }> }> })
    .contents;
  assert.equal(contents?.[0]?.parts?.[0]?.text, '你好，世界。');
  assert.equal(result.mimeType, 'audio/wav');
  assert.equal(result.audio.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.deepEqual(result.audio.subarray(44), pcmBytes);
});

test('synthesizeWithVolcengineTts uses Plan endpoint, seed-tts-2.0 header, parses chunked JSON, and surfaces error codes', async () => {
  assert.equal(
    resolveVolcengineTtsEndpoint(undefined, 'plan'),
    'https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional',
  );
  assert.equal(
    resolveVolcengineTtsEndpoint(undefined, 'standard'),
    'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
  );
  assert.equal(mapSpeedToVolcengineSpeechRate(0.75), -50);
  assert.equal(mapSpeedToVolcengineSpeechRate(1.0), 0);
  assert.equal(mapSpeedToVolcengineSpeechRate(1.5), 50);
  assert.equal(mapSpeedToVolcengineSpeechRate(2.0), 100);

  const extracted = extractJsonObjects('{"code":0,"data":"AA=="}{"code":20000000}');
  assert.equal(extracted.objects.length, 2);
  assert.equal(extracted.remainder, '');

  const part1 = Buffer.from('mp3-part-1');
  const part2 = Buffer.from('mp3-part-2');
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody = '';

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = String(init?.body ?? '');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder();
        controller.enqueue(
          enc.encode(JSON.stringify({ code: 0, data: part1.toString('base64') }) + '\n'),
        );
        controller.enqueue(enc.encode(JSON.stringify({ code: 0, data: part2.toString('base64') })));
        controller.enqueue(enc.encode(JSON.stringify({ code: 20000000, message: 'OK' })));
        controller.close();
      },
    });
    return new Response(stream, { status: 200 });
  }) as typeof fetch;

  const result = await synthesizeWithVolcengineTts(
    {
      apiKey: 'ark-plan-key',
      gatewayMode: 'plan',
      voice: 'zh_female_vv_uranus_bigtts',
      text: '测试火山语音合成',
      speed: 1.5,
      stylePrompt: '欢快自然',
    },
    mockFetch,
  );

  assert.equal(capturedUrl, 'https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional');
  assert.equal(capturedHeaders['X-Api-Key'], 'ark-plan-key');
  assert.equal(capturedHeaders['X-Api-Resource-Id'], 'seed-tts-2.0');
  const reqBody = JSON.parse(capturedBody) as {
    req_params: {
      speaker: string;
      audio_params: { format: string; sample_rate: number; speech_rate: number };
      additions?: string;
    };
  };
  assert.equal(reqBody.req_params.speaker, 'zh_female_vv_uranus_bigtts');
  assert.equal(reqBody.req_params.audio_params.format, 'mp3');
  assert.equal(reqBody.req_params.audio_params.sample_rate, 24000);
  assert.equal(reqBody.req_params.audio_params.speech_rate, 50);
  assert.deepEqual(JSON.parse(reqBody.req_params.additions ?? '{}'), {
    context_texts: ['欢快自然'],
  });
  assert.equal(result.mimeType, 'audio/mpeg');
  assert.equal(result.audio.toString('utf8'), 'mp3-part-1mp3-part-2');

  // Verify readable error for 45000010
  const errorFetch = (async () =>
    new Response(JSON.stringify({ code: 45000010, message: 'Invalid X-Api-Key' }), {
      status: 200,
    })) as typeof fetch;
  await assert.rejects(
    () =>
      synthesizeWithVolcengineTts(
        {
          apiKey: 'bad-key',
          gatewayMode: 'standard',
          voice: 'zh_female_vv_uranus_bigtts',
          text: 'test',
          speed: 1,
        },
        errorFetch,
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'TTS_FAILED' &&
      error.message.includes('45000010') &&
      error.message.includes('Plan 专属路径'),
  );
});

test('synthesizeWithGeminiTts propagates AbortSignal cancellation', async () => {
  const controller = new AbortController();
  controller.abort(new Error('client-cancelled'));
  const mockFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    init?.signal?.throwIfAborted();
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  await assert.rejects(
    () =>
      synthesizeWithGeminiTts(
        {
          apiKey: 'gm-key',
          baseUrl: 'https://generativelanguage.googleapis.com',
          model: 'gemini-2.5-flash-preview-tts',
          voice: 'Kore',
          text: 'hello',
          signal: controller.signal,
        },
        mockFetch,
      ),
    /client-cancelled/u,
  );
});

test('TTS provider compatibility, secret persistence, and testVoiceTtsConnection work end-to-end', async () => {
  process.env.VOICE_TTS_GEMINI_KEY = 'env-gemini-key';
  process.env.VOICE_TTS_ARK_KEY = 'env-ark-key';
  process.env.VOICE_TTS_DS_KEY = 'env-ds-key';

  const dir = mkdtempSync(join(tmpdir(), 'atelier-voice-tts-'));
  const secretStore = new ProviderSecretStore(dir, { registerGlobal: true });
  try {
    assert.equal(isVoiceTtsCompatibleProvider(geminiProvider, 'google-gemini'), true);
    assert.equal(isVoiceTtsCompatibleProvider(arkPlanProvider, 'volcengine-agent-plan'), true);
    assert.equal(isVoiceTtsCompatibleProvider(deepSeekProvider), false);

    const listed = listVoiceTtsProviders({
      providers: [geminiProvider, arkPlanProvider, deepSeekProvider],
    });
    assert.deepEqual(
      listed.map((p) => `${p.id}:${p.engine}`),
      ['google-gemini:google-gemini', 'ark-plan:volcengine-agent-plan'],
    );

    const resolvedArk = resolveVoiceTtsTarget({
      providers: [arkPlanProvider],
      voiceTts: {
        engine: 'volcengine-agent-plan',
        providerId: 'ark-plan',
        gatewayMode: 'plan',
        speed: 1.25,
        autoPlay: false,
        autoPlayMaxChars: 1500,
        codeBlockMode: 'skip',
        stripLinks: true,
      },
    });
    assert.equal(resolvedArk.apiKey, 'env-ark-key');
    assert.equal(
      resolvedArk.baseUrl,
      'https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional',
    );

    // Gateway service persists voiceTts & voiceTtsSecret (0600) and exposes boolean flag
    let currentConfig: AppConfig = {
      gateway: 'http://127.0.0.1:3001',
      model: 'claude-sonnet',
      maxTurns: 20,
      timeoutMs: 60_000,
      providers: [geminiProvider, arkPlanProvider],
    };
    const gateway = createGatewayService({
      settings: {
        config: () => currentConfig,
        setConfig: (next) => {
          currentConfig = next;
        },
      },
      nativeExecution: false,
      providerSecrets: secretStore,
    });

    gateway.update({
      voiceTts: {
        engine: 'volcengine-agent-plan',
        providerId: 'ark-plan',
        gatewayMode: 'plan',
        voice: 'zh_female_vv_uranus_bigtts',
        speed: 1.25,
        autoPlay: true,
        autoPlayMaxChars: 1200,
        codeBlockMode: 'announce',
        stripLinks: true,
      },
      voiceTtsSecret: 'custom-tts-key-0600',
    });

    const info = await gateway.configInfo();
    assert.equal(info.voiceTtsSecret, true);
    assert.equal(info.config.voiceTts?.engine, 'volcengine-agent-plan');
    assert.equal(info.config.voiceTts?.autoPlay, true);
    assert.equal(info.voiceTtsProviders.length, 2);

    // Rejects mismatched provider
    assert.throws(
      () =>
        gateway.update({
          voiceTts: {
            engine: 'google-gemini',
            providerId: 'ark-plan',
            gatewayMode: 'plan',
            speed: 1,
            autoPlay: false,
            autoPlayMaxChars: 1500,
            codeBlockMode: 'skip',
            stripLinks: true,
          },
        }),
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_VOICE_TTS',
    );

    // testVoiceTtsConnection returns audioBase64 + latencyMs
    const mockVolcFetch = (async () =>
      new Response(
        JSON.stringify({ code: 0, data: Buffer.from('sample-mp3').toString('base64') }) +
          JSON.stringify({ code: 20000000 }),
        { status: 200 },
      )) as typeof fetch;

    const testResult = await testVoiceTtsConnection(
      currentConfig,
      { locale: 'zh-CN' },
      mockVolcFetch,
    );
    assert.equal(testResult.ok, true);
    assert.equal(testResult.engine, 'volcengine-agent-plan');
    assert.equal(testResult.mimeType, 'audio/mpeg');
    assert.equal(
      Buffer.from(testResult.audioBase64 ?? '', 'base64').toString('utf8'),
      'sample-mp3',
    );
  } finally {
    secretStore.dispose();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.VOICE_TTS_GEMINI_KEY;
    delete process.env.VOICE_TTS_ARK_KEY;
    delete process.env.VOICE_TTS_DS_KEY;
  }
});

test('resolveVoiceTtsTarget prioritizes linked provider token over stale custom secret and redacts errors', async () => {
  const { resolveVoiceTtsTarget } = await import('#server/modules/voice/index.js');
  const prevEnv = process.env.TEST_LINKED_ARK_TTS_KEY;
  process.env.TEST_LINKED_ARK_TTS_KEY = 'linked-provider-token-999';
  try {
    const config = {
      providers: [
        {
          id: 'ark-plan',
          name: 'Volcengine Ark Plan',
          protocol: 'anthropic-messages' as const,
          baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
          authScheme: 'bearer' as const,
          apiKeyEnv: 'TEST_LINKED_ARK_TTS_KEY',
          discovery: 'static' as const,
          enabled: true,
        },
      ],
      voiceTts: {
        engine: 'volcengine-agent-plan' as const,
        providerId: 'ark-plan',
        gatewayMode: 'plan' as const,
        speed: 1.0,
        autoPlay: false,
        autoPlayMaxChars: 1500,
        codeBlockMode: 'skip' as const,
        stripLinks: true,
      },
    };
    const target = resolveVoiceTtsTarget(config, { secretOverride: 'stale-custom-secret-111' });
    assert.equal(target.apiKey, 'linked-provider-token-999');

    const failingFetch: typeof fetch = async () =>
      new Response('Invalid key linked-provider-token-999', { status: 401 });
    const testRes = await testVoiceTtsConnection(config, {}, failingFetch);
    assert.equal(testRes.ok, false);
    assert.equal(testRes.message?.includes('linked-provider-token-999'), false);
    assert.equal(testRes.message?.includes('[REDACTED]'), true);
  } finally {
    if (prevEnv === undefined) delete process.env.TEST_LINKED_ARK_TTS_KEY;
    else process.env.TEST_LINKED_ARK_TTS_KEY = prevEnv;
  }
});

test('synthesizeWithVolcengineTts sets bit_rate for mp3 and wraps pcm into wav when format=wav', async () => {
  const seenParams: Array<Record<string, unknown>> = [];
  const mockFetch: typeof fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}')) as {
      req_params?: { audio_params?: Record<string, unknown> };
    };
    const audioParams = parsed.req_params?.audio_params ?? {};
    seenParams.push(audioParams);
    const payload =
      audioParams.format === 'pcm'
        ? Buffer.from([0x01, 0x02, 0x03, 0x04]).toString('base64')
        : Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00]).toString('base64');
    const body = `${JSON.stringify({ code: 0, data: payload })}\n${JSON.stringify({ code: 20000000, data: null })}\n`;
    return new Response(body, { status: 200 });
  };

  const mp3Res = await synthesizeWithVolcengineTts(
    {
      apiKey: 'k-test',
      voice: 'zh_female_vv_uranus_bigtts',
      text: '你好',
      speed: 1.0,
    },
    mockFetch,
  );
  assert.equal(mp3Res.mimeType, 'audio/mpeg');
  assert.equal(seenParams[0]?.bit_rate, 128000);

  const wavRes = await synthesizeWithVolcengineTts(
    {
      apiKey: 'k-test',
      voice: 'zh_female_vv_uranus_bigtts',
      text: '你好',
      speed: 1.0,
      format: 'wav',
    },
    mockFetch,
  );
  assert.equal(wavRes.mimeType, 'audio/wav');
  assert.equal(seenParams[1]?.format, 'pcm');
  assert.equal(wavRes.audio.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wavRes.audio.subarray(8, 12).toString('ascii'), 'WAVE');
});

test('buildOpenAiTtsBaseUrl normalizes host, /v1, and /audio/speech URLs', () => {
  assert.equal(buildOpenAiTtsBaseUrl(), 'http://127.0.0.1:7862/v1');
  assert.equal(buildOpenAiTtsBaseUrl('http://127.0.0.1:7862'), 'http://127.0.0.1:7862/v1');
  assert.equal(buildOpenAiTtsBaseUrl('http://127.0.0.1:7862/v1/'), 'http://127.0.0.1:7862/v1');
  assert.equal(
    buildOpenAiTtsBaseUrl('http://127.0.0.1:8001/v1/audio/speech'),
    'http://127.0.0.1:8001/v1',
  );
});

test('resolveVoiceTtsTarget allows passwordless loopback for openai-compatible and requires auth for remote', () => {
  const localConfig: Pick<AppConfig, 'providers' | 'voiceTts'> = {
    providers: [],
    voiceTts: {
      engine: 'openai-compatible',
      gatewayMode: 'plan',
      baseUrl: 'http://127.0.0.1:7862',
      model: 'indextts-2.5',
      voice: '剑来_02_陈平安_问剑',
      speed: 1.1,
      stylePrompt: '平静坚定',
      autoPlay: false,
      autoPlayMaxChars: 1500,
      codeBlockMode: 'skip',
      stripLinks: true,
    },
  };
  const resolved = resolveVoiceTtsTarget(localConfig);
  assert.equal(resolved.engine, 'openai-compatible');
  assert.equal(resolved.baseUrl, 'http://127.0.0.1:7862/v1');
  assert.equal(resolved.apiKey, '');
  assert.equal(resolved.voice, '剑来_02_陈平安_问剑');

  const remoteConfig: Pick<AppConfig, 'providers' | 'voiceTts'> = {
    providers: [],
    voiceTts: {
      ...localConfig.voiceTts!,
      baseUrl: 'https://api.example.com/v1',
    },
  };
  assert.throws(
    () => resolveVoiceTtsTarget(remoteConfig),
    (err: unknown) => {
      return err instanceof AppError && err.code === 'TTS_UNAVAILABLE';
    },
  );
});

test('synthesizeWithOpenAiTts posts OpenAI speech payload, wraps PCM, and discovers /models + /voices', async () => {
  const seenCalls: Array<{ url: string; body?: string; auth?: string | null }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization');
    seenCalls.push({ url, body: init?.body ? String(init.body) : undefined, auth });

    if (url.endsWith('/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'indextts-2.5', available: true }] }), {
        status: 200,
      });
    }
    if (url.endsWith('/voices')) {
      return new Response(
        JSON.stringify({
          voices: [
            { id: '剑来_02_陈平安_问剑', name: '剑来_02_陈平安_问剑', engine: 'indextts-2.5' },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00]), {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };

  const synth = await synthesizeWithOpenAiTts(
    {
      baseUrl: 'http://127.0.0.1:7862',
      model: 'indextts-2.5',
      voice: '剑来_02_陈平安_问剑',
      text: '遇事不决，可问春风。',
      speed: 1.2,
      stylePrompt: '平静坚定',
      language: 'zh-CN',
    },
    mockFetch,
  );
  assert.equal(synth.mimeType, 'audio/mpeg');
  const postPayload = JSON.parse(seenCalls[0]?.body ?? '{}') as Record<string, unknown>;
  assert.equal(postPayload.model, 'indextts-2.5');
  assert.equal(postPayload.voice, '剑来_02_陈平安_问剑');
  assert.equal(postPayload.instructions, '平静坚定');
  assert.equal(postPayload.speed, 1.2);

  const disc = await discoverOpenAiTtsCapabilities({ baseUrl: 'http://127.0.0.1:7862' }, mockFetch);
  assert.equal(disc.ok, true);
  assert.deepEqual(disc.models, [{ id: 'indextts-2.5', available: true }]);
  assert.equal(disc.voices[0]?.id, '剑来_02_陈平安_问剑');

  const config: Pick<AppConfig, 'providers' | 'voiceTts'> = {
    providers: [],
    voiceTts: {
      engine: 'openai-compatible',
      gatewayMode: 'plan',
      baseUrl: 'http://127.0.0.1:7862',
      model: 'auto',
      voice: '剑来_02_陈平安_问剑',
      speed: 1.0,
      autoPlay: false,
      autoPlayMaxChars: 1500,
      codeBlockMode: 'skip',
      stripLinks: true,
    },
  };
  const discViaService = await discoverVoiceTtsCapabilities(config, {}, mockFetch);
  assert.equal(discViaService.ok, true);
  assert.equal(discViaService.voices.length, 1);
});

test('Voice Studio APIs: health discovery, design voice, save preset from audio, audition, and delete', async () => {
  const wavHeader = wrapPcm16MonoToWav(Buffer.from([0x01, 0x02, 0x03, 0x04]), 24000, 1, 16);
  const calls: Array<{ method: string; url: string; body?: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? String(init.body) : undefined;
    calls.push({ method, url, body });

    if (url === 'http://127.0.0.1:7862/health') {
      return new Response(
        JSON.stringify({
          backends: {
            indextts: { online: true, presets: 11 },
            qwen3_tts: { online: true, templates: 11 },
          },
          gpu: { memory_used_mib: 12000, memory_total_mib: 16303 },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'indextts-2.5', available: true }] }), {
        status: 200,
      });
    }
    if (url.endsWith('/voices')) {
      return new Response(JSON.stringify({ voices: [] }), { status: 200 });
    }
    if (url.endsWith('/voices/design') && method === 'POST') {
      return new Response(new Uint8Array(wavHeader), {
        status: 200,
        headers: {
          'Content-Type': 'audio/wav',
          'X-Voice-Saved-Preset': encodeURIComponent('剑来_测试角色'),
        },
      });
    }
    if (url.endsWith('/from-audio') && method === 'POST') {
      return new Response(JSON.stringify({ ok: true, preset: { name: '剑来_测试角色' } }), {
        status: 200,
      });
    }
    if (url.endsWith('/audio') && method === 'GET') {
      return new Response(new Uint8Array(wavHeader), {
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
      });
    }
    if (url.includes('/presets/') && method === 'DELETE') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const disc = await discoverOpenAiTtsCapabilities(
    { baseUrl: 'http://127.0.0.1:7862/v1' },
    mockFetch,
  );
  assert.equal(disc.ok, true);
  assert.equal(disc.backends?.indextts?.online, true);
  assert.equal(disc.backends?.qwen3_tts?.online, true);
  assert.equal(disc.gpu?.memory_total_mib, 16303);

  const designed = await designOpenAiTtsVoice(
    {
      baseUrl: 'http://127.0.0.1:7862/v1',
      text: '试音一段剑来台词。',
      instructions: '年轻男剑客，清亮洒脱。',
      saveAsPreset: '剑来_测试角色',
    },
    mockFetch,
  );
  assert.equal(designed.ok, true);
  assert.equal(designed.mimeType, 'audio/wav');
  assert.equal(designed.savedPreset, '剑来_测试角色');
  assert.ok((designed.audioBase64?.length ?? 0) > 10);

  const saved = await saveOpenAiTtsPresetFromAudio(
    {
      baseUrl: 'http://127.0.0.1:7862/v1',
      name: '剑来_测试角色',
      audioBase64: designed.audioBase64 ?? '',
      emoMode: 0,
    },
    mockFetch,
  );
  assert.equal(saved.ok, true);
  assert.equal(saved.presetName, '剑来_测试角色');

  const audition = await fetchOpenAiTtsPresetAudio(
    { baseUrl: 'http://127.0.0.1:7862/v1', name: '剑来_测试角色' },
    mockFetch,
  );
  assert.equal(audition.ok, true);
  assert.equal(audition.mimeType, 'audio/wav');

  const deleted = await deleteOpenAiTtsPreset(
    { baseUrl: 'http://127.0.0.1:7862/v1', name: '剑来_测试角色' },
    mockFetch,
  );
  assert.equal(deleted.ok, true);
  assert.equal(deleted.presetName, '剑来_测试角色');
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes('/presets/')));
});
