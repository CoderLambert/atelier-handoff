/**
 * @file 验证多 ProviderEndpoint 配置校验、OpenAIChatTransport 协议转换、通用模型发现与 GatewayService 集成。
 * @implementation 覆盖回环/HTTPS 端点安全策略、LiteLLM 与 DeepSeek Chat Completions 载荷/响应归一化、缓存用量映射与目录合并。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import {
  isSafeProviderEndpointUrl,
  providerEndpointSchema,
  type AppConfig,
  type ProviderEndpoint,
} from '../../shared/types.js';
import { createGatewayService } from '../../server/modules/gateway/service.js';
import { discoverProviderModels } from '../../server/modules/providers/discovery.js';
import {
  buildOpenAIChatBody,
  defaultLlmClient,
  LlmError,
} from '../../server/modules/providers/llm-client.js';
import {
  resolveChatCompletionsEndpoint,
  resolveDiscoveryEndpoint,
  resolveModelTarget,
} from '../../server/modules/providers/resolver.js';

test('providerEndpointSchema enforces HTTPS for remote hosts and allows loopback HTTP without credentials', () => {
  assert.equal(isSafeProviderEndpointUrl('http://127.0.0.1:4000'), true);
  assert.equal(isSafeProviderEndpointUrl('http://localhost:4000/v1'), true);
  assert.equal(isSafeProviderEndpointUrl('https://api.deepseek.com/anthropic'), true);
  assert.equal(isSafeProviderEndpointUrl('http://api.deepseek.com/anthropic'), false);
  assert.equal(isSafeProviderEndpointUrl('https://user:pass@api.deepseek.com'), false);
  assert.equal(isSafeProviderEndpointUrl('https://api.deepseek.com?key=123'), false);

  assert.equal(
    providerEndpointSchema.safeParse({
      id: 'magpie',
      name: 'Reserved',
      protocol: 'openai-chat',
      baseUrl: 'http://127.0.0.1:4000',
    }).success,
    false,
  );
  assert.equal(
    providerEndpointSchema.safeParse({
      id: 'litellm',
      name: 'Local LiteLLM',
      protocol: 'openai-chat',
      baseUrl: 'http://127.0.0.1:4000',
      apiKeyEnv: 'LITELLM_API_KEY',
    }).success,
    true,
  );
});

test('resolveModelTarget routes <providerId>:<modelId> and normalizes Chat Completions and discovery URLs', () => {
  assert.equal(
    resolveChatCompletionsEndpoint('http://127.0.0.1:4000/v1/')?.href,
    'http://127.0.0.1:4000/v1/chat/completions',
  );
  assert.equal(
    resolveChatCompletionsEndpoint('https://api.deepseek.com')?.href,
    'https://api.deepseek.com/v1/chat/completions',
  );
  assert.equal(
    resolveDiscoveryEndpoint('http://127.0.0.1:4000/v1', 'openai-models')?.href,
    'http://127.0.0.1:4000/v1/models',
  );

  const previous = process.env.TEST_DEEPSEEK_PROVIDER_KEY;
  process.env.TEST_DEEPSEEK_PROVIDER_KEY = 'sk-test-provider-secret';
  try {
    const provider: ProviderEndpoint = {
      id: 'deepseek',
      name: 'DeepSeek Direct',
      enabled: true,
      protocol: 'openai-chat',
      baseUrl: 'https://api.deepseek.com',
      authScheme: 'bearer',
      apiKeyEnv: 'TEST_DEEPSEEK_PROVIDER_KEY',
      discovery: 'openai-models',
    };
    const target = resolveModelTarget({
      gateway: 'http://127.0.0.1:3001',
      model: 'deepseek:deepseek-flash',
      providers: [provider],
    });
    assert.equal(target.providerKind, 'provider');
    assert.equal(target.providerId, 'deepseek');
    assert.equal(target.protocol, 'openai-chat');
    assert.equal(target.upstreamModelId, 'deepseek-flash');
    assert.equal(target.token, 'sk-test-provider-secret');
    assert.equal(target.profile.vendor, 'deepseek');
    assert.equal(target.profile.contextWindow, undefined);

    const paused: ProviderEndpoint = {
      ...provider,
      id: 'paused',
      enabled: false,
      authScheme: 'none',
    };
    const pausedTarget = resolveModelTarget({
      gateway: 'http://127.0.0.1:3001',
      model: 'paused:deepseek-flash',
      providers: [paused],
    });
    assert.equal(pausedTarget.providerKind, 'provider');
    assert.equal(pausedTarget.providerId, 'paused');
    assert.equal(pausedTarget.upstreamModelId, 'deepseek-flash');
  } finally {
    if (previous === undefined) delete process.env.TEST_DEEPSEEK_PROVIDER_KEY;
    else process.env.TEST_DEEPSEEK_PROVIDER_KEY = previous;
  }
});

test('OpenAIChatTransport translates thinking mode, reasoning_content, tool_calls, cache usage, and 4xx errors', async (t) => {
  const seenRequests: {
    url: string | undefined;
    auth: string | undefined;
    body: Record<string, unknown>;
  }[] = [];
  let mode: 'reasoning-reply' | 'tool-call' | 'error-429' = 'reasoning-reply';

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    seenRequests.push({
      url: req.url,
      auth: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
    });

    if (mode === 'error-429') {
      res.writeHead(429, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          error: {
            type: 'rate_limit_error',
            message: 'quota exceeded for sk-abcdef1234567890abcdef123456',
          },
        }),
      );
      return;
    }
    if (mode === 'tool-call') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                content: null,
                reasoning_content: 'Need to inspect status',
                tool_calls: [
                  {
                    id: 'call_1',
                    type: 'function',
                    function: { name: 'git_status', arguments: '{"short":true}' },
                  },
                ],
              },
            },
          ],
          usage: {
            prompt_tokens: 200,
            completion_tokens: 30,
            prompt_tokens_details: { cached_tokens: 80 },
          },
        }),
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              reasoning_content: 'internal step-by-step',
              content: 'concise answer',
            },
          },
        ],
        usage: {
          prompt_tokens: 150,
          completion_tokens: 45,
          prompt_cache_hit_tokens: 100,
          prompt_cache_miss_tokens: 50,
        },
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const port = (server.address() as AddressInfo).port;
  const target = resolveModelTarget({
    gateway: 'http://127.0.0.1:3001',
    model: 'litellm:deepseek-flash',
    providers: [
      {
        id: 'litellm',
        name: 'LiteLLM',
        enabled: true,
        protocol: 'openai-chat',
        baseUrl: `http://127.0.0.1:${port}`,
        authScheme: 'bearer',
        discovery: 'openai-models',
      },
    ],
  });

  // Verify utility task disables thinking and strips conflicting tool_choice in reasoning mode
  const reasoningBody = buildOpenAIChatBody({
    target,
    taskKind: 'reasoning',
    system: 'Be exact.',
    maxTokens: 4096,
    effort: 'max',
    messages: [{ role: 'user', content: 'analyze' }],
    tools: [{ name: 'git_status', description: 'status', input_schema: { type: 'object' } }],
    toolChoice: { type: 'tool', name: 'git_status' },
    signal: new AbortController().signal,
  });
  assert.equal('thinking' in reasoningBody, false);
  assert.equal(reasoningBody.reasoning_effort, 'max');
  assert.equal(reasoningBody.max_tokens, 4096);
  assert.equal('max_completion_tokens' in reasoningBody, false);
  assert.equal('tool_choice' in reasoningBody, false);

  const ok = await defaultLlmClient.send({
    target,
    taskKind: 'utility',
    system: 'Rewrite cleanly.',
    maxTokens: 512,
    messages: [{ role: 'user', content: 'draft' }],
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(seenRequests[0]?.url, '/v1/chat/completions');
  assert.equal(seenRequests[0]?.body.max_tokens, 512);
  assert.equal('max_completion_tokens' in (seenRequests[0]?.body ?? {}), false);
  assert.deepEqual(seenRequests[0]?.body.thinking, { type: 'disabled' });
  assert.equal(ok.stopReason, 'end_turn');
  assert.equal(ok.text, 'concise answer');
  assert.equal(ok.content[0]?.type, 'thinking');
  assert.deepEqual(ok.usage, {
    inputTokens: 50,
    outputTokens: 45,
    cacheReadTokens: 100,
    cacheCreationTokens: 0,
  });

  mode = 'tool-call';
  const toolRes = await defaultLlmClient.send({
    target,
    taskKind: 'reasoning',
    maxTokens: 512,
    messages: [{ role: 'user', content: 'status' }],
    tools: [{ name: 'git_status', input_schema: { type: 'object' } }],
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(toolRes.stopReason, 'tool_use');
  assert.deepEqual(
    toolRes.content.find((block) => block.type === 'tool_use'),
    { type: 'tool_use', id: 'call_1', name: 'git_status', input: { short: true } },
  );
  assert.equal(toolRes.usage?.inputTokens, 120);
  assert.equal(toolRes.usage?.cacheReadTokens, 80);

  mode = 'error-429';
  await assert.rejects(
    () =>
      defaultLlmClient.send({
        target,
        taskKind: 'utility',
        maxTokens: 256,
        messages: [{ role: 'user', content: 'hi' }],
        signal: AbortSignal.timeout(5000),
      }),
    (error: unknown) =>
      error instanceof LlmError &&
      error.kind === 'http' &&
      error.details.httpStatus === 429 &&
      !error.details.upstreamMessage?.includes('sk-abcdef1234567890abcdef123456'),
  );
});

test('OpenAIChatTransport uses max_completion_tokens, developer role, and clamped effort for OpenAI models', () => {
  const provider: ProviderEndpoint = {
    id: 'openai',
    name: 'OpenAI',
    enabled: true,
    protocol: 'openai-chat',
    baseUrl: 'https://api.openai.com/v1',
    authScheme: 'bearer',
    discovery: 'static',
    models: ['gpt-4.1', 'o3'],
  };
  const o3 = resolveModelTarget({
    gateway: 'http://127.0.0.1:3001',
    model: 'openai:o3',
    providers: [provider],
  });
  const reasoningBody = buildOpenAIChatBody({
    target: o3,
    taskKind: 'reasoning',
    system: 'Be exact.',
    maxTokens: 4096,
    effort: 'max',
    messages: [{ role: 'user', content: 'analyze' }],
    signal: new AbortController().signal,
  });
  assert.equal(reasoningBody.max_completion_tokens, 4096);
  assert.equal('max_tokens' in reasoningBody, false);
  assert.equal(reasoningBody.reasoning_effort, 'high');
  assert.deepEqual(reasoningBody.messages, [
    { role: 'developer', content: 'Be exact.' },
    { role: 'user', content: 'analyze' },
  ]);
  assert.equal('thinking' in reasoningBody, false);

  const gpt = resolveModelTarget({
    gateway: 'http://127.0.0.1:3001',
    model: 'openai:gpt-4.1',
    providers: [provider],
  });
  const utilityBody = buildOpenAIChatBody({
    target: gpt,
    taskKind: 'utility',
    system: 'Rewrite.',
    maxTokens: 512,
    messages: [{ role: 'user', content: 'draft' }],
    signal: new AbortController().signal,
  });
  assert.equal(utilityBody.max_completion_tokens, 512);
  assert.deepEqual(utilityBody.messages, [
    { role: 'system', content: 'Rewrite.' },
    { role: 'user', content: 'draft' },
  ]);
  assert.equal('thinking' in utilityBody, false);

  assert.throws(
    () =>
      buildOpenAIChatBody({
        target: gpt,
        taskKind: 'utility',
        maxTokens: 128,
        messages: [
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }] },
        ],
        signal: new AbortController().signal,
      }),
    (error: unknown) => error instanceof LlmError && error.kind === 'unsupported-input',
  );
});

test('discoverProviderModels and GatewayService merge OpenAI /v1/models and static providers with capabilities', async (t) => {
  const litellm = createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          data: [
            { id: 'deepseek-flash', owned_by: 'deepseek', vision: true },
            { id: 'deepseek-v4-pro', owned_by: 'deepseek', image_input: false },
          ],
          has_more: false,
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => litellm.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    litellm.closeAllConnections();
    await new Promise<void>((resolve) => litellm.close(() => resolve()));
  });
  const port = (litellm.address() as AddressInfo).port;

  const providers: ProviderEndpoint[] = [
    {
      id: 'litellm',
      name: 'LiteLLM Proxy',
      enabled: true,
      protocol: 'openai-chat',
      baseUrl: `http://127.0.0.1:${port}`,
      authScheme: 'none',
      discovery: 'openai-models',
    },
    {
      id: 'static-ds',
      name: 'Static DeepSeek',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.deepseek.com/anthropic',
      authScheme: 'bearer',
      discovery: 'static',
      models: ['deepseek-v4-pro'],
    },
  ];

  const discovered = await discoverProviderModels(providers);
  assert.equal(discovered.discovery.litellm?.status, 'ready');
  assert.equal(discovered.discovery['static-ds']?.status, 'ready');
  assert.equal(discovered.models.length, 3);

  let currentConfig: AppConfig = {
    gateway: 'http://127.0.0.1:65520',
    model: 'litellm:deepseek-flash',
    providers,
    maxTurns: 10,
    timeoutMs: 30_000,
  };
  const gateway = createGatewayService({
    settings: {
      config: () => currentConfig,
      setConfig: (next) => {
        currentConfig = next;
      },
    },
    nativeExecution: false,
  });
  t.after(() => gateway.dispose());

  const catalog = await gateway.models(true);
  assert.equal(catalog.discovery.providers?.litellm?.status, 'ready');
  assert.ok(catalog.models.some((model) => model.id === 'litellm:deepseek-flash'));
  assert.ok(catalog.models.some((model) => model.id === 'static-ds:deepseek-v4-pro'));
  assert.equal(
    (await gateway.resolveModelCapabilities('litellm:deepseek-v4-pro')).imageInput,
    false,
  );
  assert.equal((await gateway.resolveModelCapabilities('litellm:deepseek-flash')).imageInput, true);

  assert.throws(
    () =>
      gateway.update({
        providers: [providers[0]!, providers[0]!],
      }),
    /Provider 编号重复/u,
  );
});
