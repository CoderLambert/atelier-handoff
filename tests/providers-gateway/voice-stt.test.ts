/**
 * @file 验证语音识别（STT）提供商兼容性过滤、目标解析守卫与服务端持久化校验。
 * @implementation 用环境变量密钥与本地回环地址覆盖 Gemini/OpenAI Whisper 正常解析，并对 Anthropic/DeepSeek 等聊天协议提供商的绑定、失效 ID 与协议不匹配做硬错误断言。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../../shared/errors.js';
import type { AppConfig, ProviderEndpoint } from '../../shared/types.js';
import { createGatewayService } from '../../server/modules/gateway/service.js';
import {
  isVoiceSttCompatibleProvider,
  listVoiceSttProviders,
  resolveVoiceSttTarget,
  sttProtocolForProvider,
} from '../../server/modules/voice/stt/target-resolver.js';
import {
  testVoiceSttConnection,
  transcribeAudio,
} from '../../server/modules/voice/stt/transcribe.js';

const geminiProvider: ProviderEndpoint = {
  id: 'google-gemini',
  name: 'Google Gemini',
  enabled: true,
  protocol: 'google-gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  authScheme: 'bearer',
  apiKeyEnv: 'VOICE_STT_GEMINI_KEY',
  discovery: 'google-models',
};

const openAiProvider: ProviderEndpoint = {
  id: 'groq-stt',
  name: 'Groq',
  enabled: true,
  protocol: 'openai-chat',
  baseUrl: 'https://api.groq.com/openai/v1',
  authScheme: 'bearer',
  apiKeyEnv: 'VOICE_STT_GROQ_KEY',
  discovery: 'static',
  models: ['whisper-large-v3-turbo'],
};

const arkProvider: ProviderEndpoint = {
  id: 'agent-plan',
  name: '火山方舟 Agent Plan',
  enabled: true,
  protocol: 'anthropic-messages',
  baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
  authScheme: 'bearer',
  apiKeyEnv: 'VOICE_STT_ARK_KEY',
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
  apiKeyEnv: 'VOICE_STT_DS_KEY',
  discovery: 'static',
  models: ['deepseek-v4-pro'],
};

test('STT compatibility helpers only accept Gemini and OpenAI-compatible protocols', () => {
  assert.equal(isVoiceSttCompatibleProvider(geminiProvider), true);
  assert.equal(isVoiceSttCompatibleProvider(openAiProvider), true);
  assert.equal(isVoiceSttCompatibleProvider(arkProvider), false);
  assert.equal(isVoiceSttCompatibleProvider(deepSeekProvider), false);
  assert.equal(sttProtocolForProvider(geminiProvider), 'google-gemini');
  assert.equal(sttProtocolForProvider(openAiProvider), 'openai-whisper');
  assert.throws(() => sttProtocolForProvider(arkProvider), /不支持语音识别/u);
});

test('listVoiceSttProviders filters by protocol, enabled flag and usable credentials', () => {
  const disabled: ProviderEndpoint = { ...openAiProvider, id: 'groq-off', enabled: false };
  const keyless: ProviderEndpoint = {
    ...openAiProvider,
    id: 'groq-keyless',
    apiKeyEnv: 'VOICE_STT_MISSING_KEY',
  };
  const keylessLocal: ProviderEndpoint = {
    ...openAiProvider,
    id: 'local-whisper',
    baseUrl: 'http://127.0.0.1:8000/v1',
    apiKeyEnv: 'VOICE_STT_MISSING_KEY',
  };
  const config = {
    providers: [
      geminiProvider,
      openAiProvider,
      arkProvider,
      deepSeekProvider,
      disabled,
      keyless,
      keylessLocal,
    ],
  } as Pick<AppConfig, 'providers'>;

  process.env.VOICE_STT_GEMINI_KEY = 'gemini-key';
  process.env.VOICE_STT_GROQ_KEY = 'groq-key';
  delete process.env.VOICE_STT_MISSING_KEY;
  try {
    const ids = listVoiceSttProviders(config).map((entry) => entry.id);
    assert.deepEqual(ids, ['google-gemini', 'groq-stt']);
  } finally {
    delete process.env.VOICE_STT_GEMINI_KEY;
    delete process.env.VOICE_STT_GROQ_KEY;
  }
});

test('resolveVoiceSttTarget resolves linked compatible providers and local custom endpoints', () => {
  process.env.VOICE_STT_GROQ_KEY = 'groq-key';
  process.env.VOICE_STT_GEMINI_KEY = 'gemini-key';
  try {
    const openAiTarget = resolveVoiceSttTarget({
      providers: [openAiProvider],
      voiceStt: { protocol: 'auto', providerId: 'groq-stt', model: 'whisper-large-v3-turbo' },
    });
    assert.equal(openAiTarget.protocol, 'openai-whisper');
    assert.equal(openAiTarget.baseUrl, 'https://api.groq.com/openai/v1');
    assert.equal(openAiTarget.apiKey, 'groq-key');
    assert.equal(openAiTarget.model, 'whisper-large-v3-turbo');

    const geminiTarget = resolveVoiceSttTarget({
      providers: [geminiProvider],
      voiceStt: { protocol: 'google-gemini', providerId: 'google-gemini' },
    });
    assert.equal(geminiTarget.protocol, 'google-gemini');

    // Local custom endpoint without any credential remains usable for self-hosted Whisper.
    const localTarget = resolveVoiceSttTarget({
      providers: [],
      voiceStt: {
        protocol: 'openai-whisper',
        baseUrl: 'http://127.0.0.1:8000/v1',
        model: 'qwen3-asr-1.7b',
      },
    });
    assert.equal(localTarget.protocol, 'openai-whisper');
    assert.equal(localTarget.baseUrl, 'http://127.0.0.1:8000/v1');
    assert.equal(localTarget.model, 'qwen3-asr-1.7b');
  } finally {
    delete process.env.VOICE_STT_GROQ_KEY;
    delete process.env.VOICE_STT_GEMINI_KEY;
  }
});

test('auto mode keeps custom Whisper endpoints on the OpenAI protocol instead of misrouting to Gemini', () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  try {
    // Regression: the Gemini resolver used to swallow a local Whisper baseUrl/model and return a
    // google-gemini protocol target pointing at an OpenAI-compatible server.
    const target = resolveVoiceSttTarget({
      providers: [arkProvider, deepSeekProvider],
      voiceStt: {
        protocol: 'auto',
        baseUrl: 'http://127.0.0.1:8000/v1',
        model: 'qwen3-asr-1.7b',
      },
    });
    assert.equal(target.protocol, 'openai-whisper');
    assert.equal(target.baseUrl, 'http://127.0.0.1:8000/v1');
    assert.equal(target.model, 'qwen3-asr-1.7b');
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGoogle === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogle;
  }
});

test('resolveVoiceSttTarget hard-fails on chat-only providers, missing links and protocol mismatch', () => {
  process.env.VOICE_STT_ARK_KEY = 'ark-key';
  process.env.VOICE_STT_GEMINI_KEY = 'gemini-key';
  try {
    assert.throws(
      () =>
        resolveVoiceSttTarget({
          providers: [arkProvider],
          voiceStt: { protocol: 'auto', providerId: 'agent-plan' },
        }),
      /不提供语音识别接口/u,
    );
    assert.throws(
      () =>
        resolveVoiceSttTarget({
          providers: [arkProvider],
          voiceStt: { protocol: 'openai-whisper', providerId: 'agent-plan' },
        }),
      /不提供语音识别接口/u,
    );
    assert.throws(
      () =>
        resolveVoiceSttTarget({
          providers: [openAiProvider],
          voiceStt: { protocol: 'auto', providerId: 'ghost-provider' },
        }),
      /不存在或已停用/u,
    );
    assert.throws(
      () =>
        resolveVoiceSttTarget({
          providers: [geminiProvider],
          voiceStt: { protocol: 'openai-whisper', providerId: 'google-gemini' },
        }),
      /协议（openai-whisper）/u,
    );
  } finally {
    delete process.env.VOICE_STT_ARK_KEY;
    delete process.env.VOICE_STT_GEMINI_KEY;
  }
});

test('GatewayService rejects STT provider links that are missing or STT-incompatible and persists valid ones', async () => {
  let savedConfig: AppConfig = {
    gateway: 'http://127.0.0.1:3001',
    model: 'fixture-model',
    maxTurns: 4,
    timeoutMs: 30_000,
    providers: [geminiProvider, openAiProvider, arkProvider],
  };
  process.env.VOICE_STT_GEMINI_KEY = 'gemini-key';
  process.env.VOICE_STT_GROQ_KEY = 'groq-key';
  const service = createGatewayService({
    settings: {
      config: () => savedConfig,
      setConfig: (next) => {
        savedConfig = next;
      },
    },
    nativeExecution: false,
  });
  try {
    const isInvalidVoiceStt = (error: unknown): boolean =>
      error instanceof AppError && error.code === 'INVALID_VOICE_STT';
    assert.throws(
      () => service.update({ voiceStt: { protocol: 'auto', providerId: 'agent-plan' } }),
      isInvalidVoiceStt,
    );
    assert.throws(
      () => service.update({ voiceStt: { protocol: 'auto', providerId: 'missing' } }),
      isInvalidVoiceStt,
    );
    assert.throws(
      () =>
        service.update({
          voiceStt: { protocol: 'google-gemini', providerId: 'groq-stt' },
        }),
      isInvalidVoiceStt,
    );

    service.update({
      voiceStt: {
        protocol: 'openai-whisper',
        providerId: 'groq-stt',
        model: 'whisper-large-v3-turbo',
      },
    });
    assert.deepEqual(savedConfig.voiceStt, {
      protocol: 'openai-whisper',
      providerId: 'groq-stt',
      model: 'whisper-large-v3-turbo',
    });

    // Unlinking drops the field and keeps the custom-endpoint path available.
    service.update({
      voiceStt: { protocol: 'openai-whisper', baseUrl: 'http://127.0.0.1:8000/v1' },
    });
    assert.equal(savedConfig.voiceStt?.providerId, undefined);

    const info = await service.configInfo();
    assert.deepEqual(
      info.voiceSttProviders?.map((entry) => entry.id),
      ['google-gemini', 'groq-stt'],
    );
  } finally {
    service.dispose();
    delete process.env.VOICE_STT_GEMINI_KEY;
    delete process.env.VOICE_STT_GROQ_KEY;
  }
});

test('Gemini STT sends x-goog-api-key header, passes timeout signal, and redacts secrets on error', async () => {
  const secret = 'AIza-super-secret-stt-key-98765';
  const seenRequests: Array<{ url: string; headers: HeadersInit | undefined; hasSignal: boolean }> =
    [];
  const failingFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seenRequests.push({ url, headers: init?.headers, hasSignal: Boolean(init?.signal) });
    return new Response(`upstream rejected key ${secret}`, { status: 401 });
  }) as typeof fetch;

  const probe = await testVoiceSttConnection(
    { providers: [], voiceStt: { protocol: 'google-gemini', model: 'gemini-2.5-flash' } },
    { voiceSttSecret: secret },
    failingFetch,
  );
  assert.equal(probe.ok, false);
  assert.equal(seenRequests.length, 1);
  assert.equal(seenRequests[0]?.url.includes('?key='), false);
  assert.equal(seenRequests[0]?.url.includes(secret), false);
  assert.equal(
    (seenRequests[0]?.headers as Record<string, string> | undefined)?.['x-goog-api-key'],
    secret,
  );
  assert.equal(seenRequests[0]?.hasSignal, true);
  assert.equal(probe.message?.includes(secret), false);
  assert.match(probe.message ?? '', /\[REDACTED\]/);

  const throwingFetch = (async () => {
    throw new Error(`fetch failed for key=${secret}`);
  }) as typeof fetch;
  const thrownProbe = await testVoiceSttConnection(
    { providers: [], voiceStt: { protocol: 'google-gemini', model: 'gemini-2.5-flash' } },
    { voiceSttSecret: secret },
    throwingFetch,
  );
  assert.equal(thrownProbe.ok, false);
  assert.equal(thrownProbe.message?.includes(secret), false);
  assert.match(thrownProbe.message ?? '', /\[REDACTED\]/);

  const prevGemini = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = secret;
  try {
    await assert.rejects(
      () =>
        transcribeAudio(
          {
            config: () => ({
              gateway: 'http://127.0.0.1:3001',
              model: 'fixture-model',
              maxTurns: 4,
              timeoutMs: 30_000,
              providers: [],
              voiceStt: { protocol: 'google-gemini', model: 'gemini-2.5-flash' },
            }),
          },
          { audioBase64: Buffer.from('audio').toString('base64'), mimeType: 'audio/ogg' },
          failingFetch,
        ),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.message.includes(secret), false);
        assert.match(err.message, /\[REDACTED\]/);
        return true;
      },
    );
    assert.equal(seenRequests[1]?.url.includes('?key='), false);
    assert.equal(
      (seenRequests[1]?.headers as Record<string, string> | undefined)?.['x-goog-api-key'],
      secret,
    );
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});
