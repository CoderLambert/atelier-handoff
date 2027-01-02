/**
 * @file 验证基于 @ai-sdk/deepseek 的独立协议适配器、多厂商注册表解耦及思考过程全链路转录与投影。
 * @implementation 覆盖 DeepSeek URL 归一化、thinking/reasoningEffort 映射、思考模式参数约束、桥接 SSE 推理流与缓存用量提取、RunTranscript 思考块捕获与前端 orderedTranscriptRows 投影。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { LanguageModel } from 'ai';
import { resolveModelProfile } from '../../shared/types.js';
import {
  deepSeekAdapter,
  normalizeDeepSeekBaseUrl,
} from '../../server/modules/providers/adapters/deepseek.js';
import {
  getProviderAdapter,
  listProviderAdapters,
} from '../../server/modules/providers/adapters/registry.js';
import {
  normalizeAnthropicBridgeRequest,
  openAnthropicBridge,
} from '../../server/modules/providers/anthropic-bridge.js';
import { discoverSingleProvider } from '../../server/modules/providers/discovery.js';
import type { ResolvedModelTarget } from '../../server/modules/providers/resolver.js';
import { RunTranscript } from '../../server/modules/runs/transcript.js';

function deepSeekTarget(overrides: Partial<ResolvedModelTarget> = {}): ResolvedModelTarget {
  const upstreamModelId = overrides.upstreamModelId ?? 'deepseek-v4-pro';
  return {
    rawModelId: `deepseek:${upstreamModelId}`,
    upstreamModelId,
    providerKind: 'provider',
    providerId: 'deepseek',
    protocol: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    authScheme: 'bearer',
    token: 'sk-ds-secret-token-123456',
    managedGateway: false,
    profile: resolveModelProfile(upstreamModelId),
    ...overrides,
  };
}

test('ProviderAdapter registry exposes decoupled adapters for all bridged protocols', () => {
  const protocols = listProviderAdapters()
    .map((adapter) => adapter.protocol)
    .sort();
  assert.deepEqual(protocols, ['deepseek', 'google-gemini', 'openai-chat', 'openai-responses']);
  assert.equal(getProviderAdapter('deepseek'), deepSeekAdapter);
  assert.throws(() => getProviderAdapter('anthropic-messages'), /不支持通过 AI SDK 桥接/);
});

test('normalizeDeepSeekBaseUrl normalizes bare, /anthropic, and custom proxy URLs', () => {
  assert.equal(normalizeDeepSeekBaseUrl('https://api.deepseek.com'), 'https://api.deepseek.com/v1');
  assert.equal(
    normalizeDeepSeekBaseUrl('https://api.deepseek.com/anthropic'),
    'https://api.deepseek.com/v1',
  );
  assert.equal(
    normalizeDeepSeekBaseUrl('https://api.deepseek.com/v1/'),
    'https://api.deepseek.com/v1',
  );
  assert.equal(
    normalizeDeepSeekBaseUrl('https://proxy.example.com/ds/v1'),
    'https://proxy.example.com/ds/v1',
  );
  assert.equal(normalizeDeepSeekBaseUrl('https://user:pass@api.deepseek.com'), undefined);
});

test('DeepSeek adapter enforces thinking-mode constraints and maps reasoningEffort', () => {
  const target = deepSeekTarget({ upstreamModelId: 'deepseek-v4-pro' });
  const normalized = normalizeAnthropicBridgeRequest(
    {
      model: 'deepseek:deepseek-v4-pro',
      stream: true,
      temperature: 0.7,
      top_p: 0.9,
      output_config: { effort: 'xhigh' },
      tools: [
        {
          name: 'read_file',
          description: 'Read a file',
          input_schema: { type: 'object', properties: { path: { type: 'string' } } },
        },
      ],
      tool_choice: { type: 'tool', name: 'read_file' },
      messages: [{ role: 'user', content: 'Analyze this repo' }],
    },
    target,
  );

  assert.deepEqual(normalized.providerOptions, {
    deepseek: {
      thinking: { type: 'enabled' },
      reasoningEffort: 'max',
    },
  });
  assert.equal(normalized.temperature, undefined);
  assert.equal(normalized.topP, undefined);
  assert.equal(normalized.toolChoice, 'auto');

  const disabled = normalizeAnthropicBridgeRequest(
    {
      model: 'deepseek:deepseek-v4-pro',
      stream: false,
      temperature: 0.4,
      top_p: 0.85,
      thinking: { type: 'disabled' },
      tools: [
        {
          name: 'read_file',
          description: 'Read a file',
          input_schema: { type: 'object', properties: { path: { type: 'string' } } },
        },
      ],
      tool_choice: { type: 'any' },
      messages: [{ role: 'user', content: 'Fast reply' }],
    },
    target,
  );

  assert.deepEqual(disabled.providerOptions, {
    deepseek: { thinking: { type: 'disabled' } },
  });
  assert.equal(disabled.temperature, 0.4);
  assert.equal(disabled.topP, 0.85);
  assert.equal(disabled.toolChoice, 'required');
});

test('Anthropic bridge streams DeepSeek reasoning-delta and promptCacheHitTokens metadata', async () => {
  const controller = new AbortController();
  const fakeModel = { specificationVersion: 'v4' } as unknown as LanguageModel;
  const bridge = await openAnthropicBridge(deepSeekTarget(), controller.signal, {
    modelFactory: () => fakeModel,
    streamTextFn: (() => ({
      fullStream: (async function* () {
        yield { type: 'reasoning-delta', text: '先检查架构边界，' };
        yield { type: 'reasoning-delta', text: '再确认适配层。' };
        yield { type: 'text-delta', text: '已完成分析。' };
        yield {
          type: 'finish',
          finishReason: 'stop',
          totalUsage: {
            inputTokens: 120,
            outputTokens: 45,
          },
          providerMetadata: {
            deepseek: { promptCacheHitTokens: 64 },
          },
        };
      })(),
    })) as unknown as NonNullable<Parameters<typeof openAnthropicBridge>[2]>['streamTextFn'],
  });

  try {
    const res = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bridge.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'deepseek:deepseek-v4-pro',
        stream: true,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    assert.equal(res.status, 200);
    const sseText = await res.text();
    assert.match(sseText, /"type":"thinking_delta","thinking":"先检查架构边界，"/);
    assert.match(sseText, /"type":"thinking_delta","thinking":"再确认适配层。"/);
    assert.match(sseText, /"type":"text_delta","text":"已完成分析。"/);
    assert.match(sseText, /"cache_read_input_tokens":64/);
    // Warm reads have no cache writes; the zero counter must still be emitted so hosts
    // can distinguish "zero writes" from "usage not reported" when computing hit ratio.
    assert.match(sseText, /"cache_creation_input_tokens":0/);
    assert.match(sseText, /"input_tokens":56/);
  } finally {
    await bridge.close();
  }
});

test('RunTranscript preserves thinking parts in order without polluting public message text', () => {
  const transcript = new RunTranscript();
  transcript.associateInput('u1', 'a1');
  const mapTool = (id: string) => `app_${id}`;

  transcript.acceptStream(
    {
      type: 'stream_event',
      event: {
        type: 'message_start',
        message: { id: 'msg_1' },
      },
      user_message_uuid: 'u1',
    } as never,
    'a1',
    mapTool,
  );
  transcript.acceptStream(
    {
      type: 'stream_event',
      event: {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: '' },
      },
      user_message_uuid: 'u1',
    } as never,
    'a1',
    mapTool,
  );
  transcript.acceptStream(
    {
      type: 'stream_event',
      event: {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: '逐步推理中…' },
      },
      user_message_uuid: 'u1',
    } as never,
    'a1',
    mapTool,
  );
  transcript.acceptStream(
    {
      type: 'stream_event',
      event: {
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'text', text: '' },
      },
      user_message_uuid: 'u1',
    } as never,
    'a1',
    mapTool,
  );
  transcript.acceptStream(
    {
      type: 'stream_event',
      event: {
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'text_delta', text: '这是最终结论。' },
      },
      user_message_uuid: 'u1',
    } as never,
    'a1',
    mapTool,
  );

  // Confirm with assistant receipt containing both thinking and text blocks
  transcript.acceptAssistant(
    {
      type: 'assistant',
      uuid: 'asst_1',
      user_message_uuid: 'u1',
      message: {
        id: 'msg_1',
        content: [
          { type: 'thinking', thinking: '逐步推理中…' },
          { type: 'text', text: '这是最终结论。' },
        ],
      },
    } as never,
    'a1',
    mapTool,
  );

  const changes = transcript.takeChanges();
  assert.equal(changes.length, 1);
  assert.equal(changes[0]?.text, '这是最终结论。');
  assert.equal(changes[0]?.transcriptParts?.length, 2);
  assert.equal(changes[0]?.transcriptParts?.[0]?.kind, 'thinking');
  assert.equal(changes[0]?.transcriptParts?.[0]?.thinking, '逐步推理中…');
  assert.equal(changes[0]?.transcriptParts?.[1]?.kind, undefined);
});

test('Google Gemini adapter maps output_config.effort to Gemini 3.x thinkingLevel and Gemini 2.5 thinkingBudget', () => {
  const gemini3 = {
    rawModelId: 'gemini:gemini-3.8-flash',
    upstreamModelId: 'gemini-3.8-flash',
    providerKind: 'provider' as const,
    providerId: 'gemini',
    protocol: 'google-gemini' as const,
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authScheme: 'x-api-key' as const,
    token: 'gm-secret',
    managedGateway: false,
    profile: resolveModelProfile('gemini-3.8-flash'),
  };
  const g3Low = normalizeAnthropicBridgeRequest(
    {
      model: 'gemini:gemini-3.8-flash',
      stream: true,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: 'Quick summary' }],
    },
    gemini3,
  );
  assert.deepEqual(g3Low.providerOptions, {
    google: { thinkingConfig: { includeThoughts: true, thinkingLevel: 'low' } },
  });

  const gemini25 = {
    ...gemini3,
    rawModelId: 'gemini:gemini-2.5-flash',
    upstreamModelId: 'gemini-2.5-flash',
    profile: resolveModelProfile('gemini-2.5-flash'),
  };
  const g25Medium = normalizeAnthropicBridgeRequest(
    {
      model: 'gemini:gemini-2.5-flash',
      stream: true,
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content: 'Balanced analysis' }],
    },
    gemini25,
  );
  assert.deepEqual(g25Medium.providerOptions, {
    google: { thinkingConfig: { includeThoughts: true, thinkingBudget: 4096 } },
  });
  assert.deepEqual(gemini3.profile.supportedEfforts, ['low', 'medium', 'high']);
});

test('DeepSeek adapter supports turning thinking off via effort=off and turning thinking on for deepseek-chat', () => {
  const v4Pro = deepSeekTarget({ upstreamModelId: 'deepseek-v4-pro' });
  const offReq = normalizeAnthropicBridgeRequest(
    {
      model: 'deepseek:deepseek-v4-pro',
      stream: true,
      temperature: 0.5,
      output_config: { effort: 'off' },
      messages: [{ role: 'user', content: 'No thinking please' }],
    },
    v4Pro,
  );
  assert.deepEqual(offReq.providerOptions, {
    deepseek: { thinking: { type: 'disabled' } },
  });
  assert.equal(offReq.temperature, 0.5);

  const dsChat = deepSeekTarget({ upstreamModelId: 'deepseek-chat' });
  const onReq = normalizeAnthropicBridgeRequest(
    {
      model: 'deepseek:deepseek-chat',
      stream: true,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: 'Think briefly' }],
    },
    dsChat,
  );
  assert.deepEqual(onReq.providerOptions, {
    deepseek: { thinking: { type: 'enabled' }, reasoningEffort: 'low' },
  });
  assert.equal(resolveModelProfile('deepseek-flash').imageInput, true);
  assert.equal(resolveModelProfile('deepseek-v4-pro').imageInput, false);
  assert.equal(resolveModelProfile('deepseek-v4-flash-vision-exp').imageInput, true);
  assert.equal(resolveModelProfile('deepseek-flash').thinkingControl, 'toggleable');
  assert.equal(resolveModelProfile('gemini-3.8-flash').thinkingControl, 'always-on');
  assert.equal(resolveModelProfile('gpt-4o').thinkingControl, 'unsupported');
});

test('discoverSingleProvider filters non-chat Google models (lyria, tts, image, robotics, computer-use, gemma) while preserving chat Gemini models', async () => {
  const { createServer } = await import('node:http');
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        models: [
          {
            name: 'models/gemini-4-hydrogen',
            displayName: 'Gemini 4 Hydrogen',
            inputTokenLimit: 1_048_576,
            supportedGenerationMethods: ['generateContent'],
            thinking: true,
          },
          {
            name: 'models/lyria-3-pro-preview',
            displayName: 'Lyria 3 Pro Preview',
            inputTokenLimit: 1_048_576,
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-robotics-er-2-preview',
            displayName: 'Gemini Robotics-ER 2 Preview',
            inputTokenLimit: 131_072,
            supportedGenerationMethods: ['generateContent'],
            thinking: true,
          },
          {
            name: 'models/gemini-2.5-computer-use-preview-10-2025',
            displayName: 'Gemini 2.5 Computer Use',
            inputTokenLimit: 131_072,
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-3.8-flash-tts',
            displayName: 'Gemini 3.8 Flash TTS',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemma-3-27b-it',
            displayName: 'Gemma 3 27B',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  try {
    const result = await discoverSingleProvider({
      id: 'google-gemini',
      name: 'Google Gemini',
      enabled: true,
      protocol: 'google-gemini',
      baseUrl: `http://127.0.0.1:${address.port}/v1beta`,
      authScheme: 'none',
      discovery: 'google-models',
    });
    assert.deepEqual(
      result.models.map((item) => item.id),
      ['google-gemini:gemini-4-hydrogen'],
    );
    assert.equal(result.models[0]?.capabilities?.reasoning, true);
    assert.equal(result.models[0]?.capabilities?.contextWindow, 1_048_576);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Anthropic bridge enforces defaultEffort=off on DeepSeek even when Claude Code CLI omits thinking from the HTTP body', () => {
  const dsFlash = deepSeekTarget({ upstreamModelId: 'deepseek-flash' });
  const normalized = normalizeAnthropicBridgeRequest(
    {
      model: 'deepseek:deepseek-flash',
      stream: true,
      temperature: 0.6,
      messages: [{ role: 'user', content: 'No thinking' }],
    },
    dsFlash,
    undefined,
    'off',
  );
  assert.deepEqual(normalized.providerOptions, {
    deepseek: { thinking: { type: 'disabled' } },
  });
  assert.equal(normalized.temperature, 0.6);
});
