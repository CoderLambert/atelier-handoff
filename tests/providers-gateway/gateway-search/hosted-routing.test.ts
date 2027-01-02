/**
 * @file 验证模型托管联网搜索路由、协议适配、显式固定、SSE 提前收敛与超时语义。
 * @implementation 使用本地合成 HTTP 替身覆盖 Anthropic、Google Gemini、OpenAI Responses、DeepSeek 借道、Agent Plan、hostedProviderId 固定、Anthropic 错误块容忍与流式提前结束。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import type { AppConfig, ProviderEndpoint } from '#shared/types.js';
import {
  clearGatewaySearchCaches,
  listHostedSearchProviders,
  resolveSearchTarget,
  searchGateway,
} from '#server/modules/gateway/search.js';
import { createGatewayService } from '#server/modules/gateway/service.js';
import { readRequestJson, readRequestText, searchRequest, startHttpFixture } from './helpers.js';

test('Shunt search uses the current model and keeps only structured citations from the requested site', async () => {
  const requests: unknown[] = [];
  let available = true;
  const fixture = await startHttpFixture(async (req, res) => {
    const body = await readRequestJson(req);
    requests.push({ path: req.url, body });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        content: available
          ? [
              { type: 'server_tool_use', name: 'web_search' },
              { type: 'web_search_tool_result', content: [] },
              {
                type: 'text',
                text: 'https://baidu.com/unverified',
                citations: [
                  { url: 'https://baike.baidu.com/item/fixture', title: 'Fixture news' },
                  { url: 'https://baidu.com.other.test/path' },
                  { url: 'https://other.test/?site=baidu.com' },
                  { url: 'https://baidu.com@other.test/' },
                ],
              },
            ]
          : [{ type: 'text', text: 'No hosted search occurred.' }],
      }),
    );
  });
  try {
    const config: AppConfig = {
      gateway: fixture.origin,
      model: 'fixture-model',
      maxTurns: 1,
      timeoutMs: 30_000,
    };
    const result = await searchGateway(config, searchRequest, AbortSignal.timeout(10_000));
    assert.deepEqual(result.sources, [
      { url: 'https://baike.baidu.com/item/fixture', title: 'Fixture news' },
    ]);
    const request = requests.at(0);
    assert.match(JSON.stringify(request), /"path":"\/v1\/messages"/);
    assert.match(JSON.stringify(request), /"model":"fixture-model"/);
    assert.match(JSON.stringify(request), /"allowed_domains":\["baidu.com"\]/);
    assert.match(JSON.stringify(request), /今天新闻/u);
    available = false;
    clearGatewaySearchCaches();
    await assert.rejects(
      searchGateway(config, searchRequest, AbortSignal.timeout(10_000)),
      /没有返回网页搜索调用/u,
    );
  } finally {
    await fixture.close();
  }
});

test('searchGateway routes google-gemini to native googleSearch and filters domains strictly', async () => {
  let receivedBody: Record<string, unknown> | undefined;
  const fixture = await startHttpFixture(async (req, res) => {
    receivedBody = await readRequestJson(req);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: 'Found results on baidu.com.' }] },
            finishReason: 'STOP',
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: 'https://news.baidu.com/top', title: 'Baidu News' } },
                { web: { uri: 'https://evil-baidu.com/fake', title: 'Fake' } },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      }),
    );
  });
  try {
    const config: AppConfig = {
      gateway: `${fixture.origin}/v1beta`,
      model: 'gemini:gemini-2.5-flash',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'gemini',
          name: 'Google Gemini',
          enabled: true,
          protocol: 'google-gemini',
          baseUrl: `${fixture.origin}/v1beta`,
          authScheme: 'none',
          discovery: 'google-models',
        },
      ],
    };
    const result = await searchGateway(config, searchRequest, AbortSignal.timeout(10_000));
    assert.deepEqual(result.sources, [{ url: 'https://news.baidu.com/top', title: 'Baidu News' }]);
    assert.ok(JSON.stringify(receivedBody).includes('googleSearch'));
  } finally {
    await fixture.close();
  }
});

test('searchGateway routes openai-responses to native webSearch and borrows search provider for DeepSeek', async () => {
  const openAiHits: string[] = [];
  const fixture = await startHttpFixture(async (req, res) => {
    const text = await readRequestText(req);
    openAiHits.push(`${req.url ?? ''}:${text}`);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        id: 'resp_search_1',
        object: 'response',
        created_at: 1700000000,
        model: 'gpt-4.1-mini',
        status: 'completed',
        output: [
          {
            id: 'ws_1',
            type: 'web_search_call',
            status: 'completed',
          },
          {
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [
              {
                type: 'output_text',
                text: 'Result from Baidu',
                annotations: [
                  {
                    type: 'url_citation',
                    start_index: 0,
                    end_index: 6,
                    url: 'https://www.baidu.com/s?wd=news',
                    title: 'Baidu Search',
                  },
                  {
                    type: 'url_citation',
                    start_index: 7,
                    end_index: 12,
                    url: 'https://other.example.com/nope',
                    title: 'Other',
                  },
                ],
              },
            ],
          },
        ],
        usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 },
      }),
    );
  });
  try {
    const openAiConfig: AppConfig = {
      gateway: `${fixture.origin}/v1`,
      model: 'openai:gpt-4.1-mini',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'openai',
          name: 'OpenAI',
          enabled: true,
          protocol: 'openai-responses',
          baseUrl: `${fixture.origin}/v1`,
          authScheme: 'none',
          discovery: 'openai-models',
        },
      ],
    };
    const directRes = await searchGateway(openAiConfig, searchRequest, AbortSignal.timeout(10_000));
    assert.deepEqual(directRes.sources, [
      { url: 'https://www.baidu.com/s?wd=news', title: 'Baidu Search' },
    ]);
    assert.match(openAiHits[0] ?? '', /"type":"web_search"/);

    const deepSeekConfig: AppConfig = {
      gateway: 'https://api.deepseek.com/anthropic',
      model: 'deepseek:deepseek-flash',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'deepseek',
          name: 'DeepSeek',
          enabled: true,
          protocol: 'anthropic-messages',
          baseUrl: 'https://api.deepseek.com/anthropic',
          authScheme: 'none',
          discovery: 'static',
          models: ['deepseek-flash'],
        },
        {
          id: 'openai',
          name: 'OpenAI',
          enabled: true,
          protocol: 'openai-responses',
          baseUrl: `${fixture.origin}/v1`,
          authScheme: 'none',
          discovery: 'openai-models',
          models: ['gpt-4.1-mini'],
        },
      ],
    };
    clearGatewaySearchCaches();
    const borrowedRes = await searchGateway(
      deepSeekConfig,
      searchRequest,
      AbortSignal.timeout(10_000),
    );
    assert.deepEqual(borrowedRes.sources, [
      { url: 'https://www.baidu.com/s?wd=news', title: 'Baidu Search' },
    ]);
    assert.equal(openAiHits.length, 2);

    const noSearchConfig: AppConfig = {
      gateway: 'https://api.deepseek.com/anthropic',
      model: 'deepseek:deepseek-flash',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'deepseek',
          name: 'DeepSeek',
          enabled: true,
          protocol: 'anthropic-messages',
          baseUrl: 'https://api.deepseek.com/anthropic',
          authScheme: 'none',
          discovery: 'static',
          models: ['deepseek-flash'],
        },
      ],
    };
    await assert.rejects(
      searchGateway(noSearchConfig, searchRequest, AbortSignal.timeout(10_000)),
      /不支持内置网页搜索/u,
    );
  } finally {
    await fixture.close();
  }
});

test('Agent Plan hosted search stays on the subscription endpoint instead of borrowing providers', () => {
  const agentPlanProvider = {
    id: 'agent-plan',
    name: '火山方舟 Agent Plan',
    enabled: true,
    protocol: 'anthropic-messages',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
    authScheme: 'bearer',
    discovery: 'static',
    models: ['glm-5.4', 'doubao-seed-2.1-lite'],
  } satisfies ProviderEndpoint;
  const googleProvider = {
    id: 'google-direct',
    name: 'Google Gemini',
    enabled: true,
    protocol: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authScheme: 'none',
    discovery: 'google-models',
  } satisfies ProviderEndpoint;

  for (const model of ['agent-plan:glm-5.4', 'agent-plan:doubao-seed-2.1-lite']) {
    const target = resolveSearchTarget({
      gateway: agentPlanProvider.baseUrl,
      model,
      managedGateway: false,
      maxTurns: 4,
      timeoutMs: 30_000,
      providers: [agentPlanProvider, googleProvider],
    });
    assert.equal(target?.providerId, 'agent-plan');
    assert.equal(target?.protocol, 'anthropic-messages');
  }

  // The metered /api/v3 base is not a plan endpoint and still borrows a native search provider.
  const meteredTarget = resolveSearchTarget({
    gateway: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'agent-plan:glm-5.4',
    managedGateway: false,
    maxTurns: 4,
    timeoutMs: 30_000,
    providers: [
      { ...agentPlanProvider, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' },
      googleProvider,
    ],
  });
  assert.equal(meteredTarget?.providerId, 'google-direct');
});

test('explicit hostedProviderId pins hosted search and rejects unusable choices', () => {
  const googleProvider = {
    id: 'google-direct',
    name: 'Google Gemini',
    enabled: true,
    protocol: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authScheme: 'none',
    discovery: 'google-models',
  } satisfies ProviderEndpoint;
  const agentPlanProvider = {
    id: 'agent-plan',
    name: '火山方舟 Agent Plan',
    enabled: true,
    protocol: 'anthropic-messages',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
    authScheme: 'none',
    discovery: 'static',
    models: ['ark-code-latest'],
  } satisfies ProviderEndpoint;
  const deepSeekProvider = {
    id: 'deepseek-direct',
    name: 'DeepSeek',
    enabled: true,
    protocol: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    authScheme: 'none',
    discovery: 'static',
    models: ['deepseek-v4-pro'],
  } satisfies ProviderEndpoint;
  const disabledAnthropic = {
    id: 'disabled-anthropic',
    name: 'Disabled Anthropic',
    enabled: false,
    protocol: 'anthropic-messages',
    baseUrl: 'https://example.test/api',
    authScheme: 'none',
    discovery: 'static',
  } satisfies ProviderEndpoint;

  const providers = [googleProvider, agentPlanProvider, deepSeekProvider, disabledAnthropic];
  const baseConfig: AppConfig = {
    gateway: agentPlanProvider.baseUrl,
    model: 'agent-plan:glm-5.4',
    managedGateway: false,
    maxTurns: 4,
    timeoutMs: 30_000,
    providers,
  };

  // The primary model itself supports hosted search, but the explicit pin must win.
  const pinned = resolveSearchTarget({
    ...baseConfig,
    webSearch: { provider: 'model', hostedProviderId: 'google-direct' },
  });
  assert.equal(pinned?.providerId, 'google-direct');
  assert.equal(pinned?.protocol, 'google-gemini');

  // A model override is honored for every protocol, including anthropic-messages.
  const overridden = resolveSearchTarget({
    ...baseConfig,
    webSearch: { provider: 'model', hostedProviderId: 'agent-plan', model: 'glm-5.4' },
  });
  assert.equal(overridden?.providerId, 'agent-plan');
  assert.equal(overridden?.upstreamModelId, 'glm-5.4');
  assert.equal(overridden?.baseUrl, 'https://ark.cn-beijing.volces.com/api/plan');

  assert.throws(
    () =>
      resolveSearchTarget({
        ...baseConfig,
        webSearch: { provider: 'model', hostedProviderId: 'missing-provider' },
      }),
    /GATEWAY_SEARCH_UNAVAILABLE|托管搜索提供商/u,
  );
  assert.throws(
    () =>
      resolveSearchTarget({
        ...baseConfig,
        webSearch: { provider: 'model', hostedProviderId: 'disabled-anthropic' },
      }),
    /托管搜索提供商/u,
  );
  assert.throws(
    () =>
      resolveSearchTarget({
        ...baseConfig,
        webSearch: { provider: 'model', hostedProviderId: 'deepseek-direct' },
      }),
    /不支持模型托管网页搜索/u,
  );

  // The picker list only contains enabled providers that can serve hosted search today.
  assert.deepEqual(
    listHostedSearchProviders(baseConfig).map((entry) => entry.id),
    ['google-direct', 'agent-plan'],
  );

  // Without the field, implicit routing is unchanged and stays on the primary.
  const implicit = resolveSearchTarget({ ...baseConfig, webSearch: { provider: 'model' } });
  assert.equal(implicit?.providerId, 'agent-plan');
});

test('GatewayService rejects an unknown hostedProviderId and persists a valid pin', () => {
  let savedConfig: AppConfig = {
    gateway: 'http://127.0.0.1:3001',
    model: 'fixture-model',
    maxTurns: 4,
    timeoutMs: 30_000,
    providers: [
      {
        id: 'agent-plan',
        name: '火山方舟 Agent Plan',
        enabled: true,
        protocol: 'anthropic-messages',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
        authScheme: 'none',
        discovery: 'static',
        models: ['ark-code-latest'],
      },
    ],
  };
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
    assert.throws(
      () => service.update({ webSearch: { provider: 'model', hostedProviderId: 'ghost' } }),
      /INVALID_WEB_SEARCH|托管搜索提供商/u,
    );
    service.update({ webSearch: { provider: 'model', hostedProviderId: 'agent-plan' } });
    assert.equal(savedConfig.webSearch?.hostedProviderId, 'agent-plan');
    service.update({ webSearch: { provider: 'auto' } });
    assert.equal(savedConfig.webSearch?.hostedProviderId, undefined);
  } finally {
    service.dispose();
  }
});

test('Anthropic hosted search tolerates a trailing tool-result error block after valid sources', async () => {
  const fixture = await startHttpFixture(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/messages') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        stop_reason: 'end_turn',
        content: [
          { type: 'server_tool_use', id: 'srv-1', name: 'web_search' },
          {
            type: 'web_search_tool_result',
            tool_use_id: 'srv-1',
            content: [
              {
                type: 'web_search_result',
                title: 'Ark release notes',
                url: 'https://docs.volcengine.com/docs/ark/release',
                encrypted_content: 'opaque',
              },
            ],
          },
          // Ark appends this terminal block when max_uses is reached; it must not discard sources.
          {
            type: 'web_search_tool_result',
            tool_use_id: 'srv-1',
            content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' },
          },
          { type: 'text', text: 'summary' },
        ],
      }),
    );
  });
  const config: AppConfig = {
    gateway: fixture.origin,
    model: 'fixture-model',
    maxTurns: 1,
    timeoutMs: 30_000,
    webSearch: { provider: 'model' },
  };
  try {
    const result = await searchGateway(
      config,
      { query: '火山引擎 发布公告' },
      AbortSignal.timeout(10_000),
      { disableCache: true },
    );
    assert.deepEqual(result.sources, [
      { url: 'https://docs.volcengine.com/docs/ark/release', title: 'Ark release notes' },
    ]);

    // A response containing only the error block still fails explicitly.
    const failingFixture = await startHttpFixture(async (_req, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          content: [
            { type: 'server_tool_use', id: 'srv-2', name: 'web_search' },
            {
              type: 'web_search_tool_result',
              tool_use_id: 'srv-2',
              content: { type: 'web_search_tool_result_error', error_code: 'upstream_error' },
            },
          ],
        }),
      );
    });
    try {
      await assert.rejects(
        searchGateway(
          { ...config, gateway: failingFixture.origin },
          { query: '无结果查询' },
          AbortSignal.timeout(10_000),
          { disableCache: true },
        ),
        (error: unknown) => error instanceof AppError && error.code === 'GATEWAY_SEARCH_FAILED',
      );
    } finally {
      await failingFixture.close();
    }
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('model override applies to the implicit Anthropic hosted-search path', async () => {
  const seenBodies: Array<Record<string, unknown>> = [];
  const fixture = await startHttpFixture(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/messages') {
      res.writeHead(404).end();
      return;
    }
    seenBodies.push(await readRequestJson(req));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        stop_reason: 'end_turn',
        content: [
          { type: 'server_tool_use', name: 'web_search' },
          {
            type: 'web_search_tool_result',
            content: [{ url: 'https://example.com/a', title: 'A' }],
          },
        ],
      }),
    );
  });
  const config: AppConfig = {
    gateway: fixture.origin,
    model: 'agent-plan:ark-code-latest',
    maxTurns: 1,
    timeoutMs: 30_000,
    webSearch: { provider: 'model', model: 'doubao-seed-2.1-lite' },
  };
  try {
    const result = await searchGateway(config, { query: '覆盖模型' }, AbortSignal.timeout(10_000), {
      disableCache: true,
    });
    assert.equal(result.sources[0]?.url, 'https://example.com/a');
    assert.equal(seenBodies[0]?.model, 'doubao-seed-2.1-lite');

    // Without an override the chat model remains in use.
    const fallback = await searchGateway(
      { ...config, webSearch: { provider: 'model' } },
      { query: '默认模型' },
      AbortSignal.timeout(10_000),
      { disableCache: true },
    );
    assert.equal(fallback.sources[0]?.url, 'https://example.com/a');
    assert.equal(seenBodies[1]?.model, 'agent-plan:ark-code-latest');
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('Anthropic SSE hosted search resolves when the tool-result block arrives and skips the summary', async () => {
  const sseEvent = (data: unknown) => `event: message\ndata: ${JSON.stringify(data)}\n\n`;
  let aborted = false;
  const fixture = await startHttpFixture(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/messages') {
      res.writeHead(404).end();
      return;
    }
    const body = (await readRequestJson(req)) as { stream?: boolean };
    assert.equal(body.stream, true);
    req.on('aborted', () => {
      aborted = true;
    });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(sseEvent({ type: 'message_start', message: { usage: {} } }));
    res.write(
      sseEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: '' },
      }),
    );
    res.write(sseEvent({ type: 'content_block_stop', index: 0 }));
    res.write(
      sseEvent({
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'server_tool_use', id: 'srv-1', name: 'web_search', input: {} },
      }),
    );
    res.write(sseEvent({ type: 'content_block_stop', index: 1 }));
    res.write(
      sseEvent({
        type: 'content_block_start',
        index: 2,
        content_block: {
          type: 'web_search_tool_result',
          tool_use_id: 'srv-1',
          content: [
            {
              type: 'web_search_result',
              title: 'Ark SSE result',
              url: 'https://docs.volcengine.com/sse',
              encrypted_content: 'opaque',
            },
          ],
        },
      }),
    );
    res.write(sseEvent({ type: 'content_block_stop', index: 2 }));
    res.write(
      sseEvent({
        type: 'content_block_start',
        index: 3,
        content_block: {
          type: 'web_search_tool_result',
          tool_use_id: 'srv-1',
          content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' },
        },
      }),
    );
    res.write(sseEvent({ type: 'content_block_stop', index: 3 }));
    // The next block marks the end of the tool phase; the client should cancel here and never
    // wait for the long model summary that follows.
    res.write(
      sseEvent({
        type: 'content_block_start',
        index: 4,
        content_block: { type: 'thinking', thinking: '' },
      }),
    );
    // Give the client a tick to cancel before draining the rest of the summary.
    setTimeout(() => {
      if (!aborted) res.end(sseEvent({ type: 'message_stop' }));
    }, 200);
  });
  const config: AppConfig = {
    gateway: fixture.origin,
    model: 'fixture-model',
    maxTurns: 1,
    timeoutMs: 30_000,
    webSearch: { provider: 'model' },
  };
  try {
    const started = Date.now();
    const result = await searchGateway(config, { query: '流式搜索' }, AbortSignal.timeout(10_000), {
      disableCache: true,
    });
    assert.ok(
      Date.now() - started < 2_000,
      'must resolve at the tool-result boundary, not at message_stop',
    );
    assert.deepEqual(result.sources, [
      { url: 'https://docs.volcengine.com/sse', title: 'Ark SSE result' },
    ]);
    assert.equal(result.diagnostics?.backend, 'anthropic-messages');
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('model-hosted search uses its own longer timeout and reports a dedicated timeout error', async () => {
  // The fixture never responds; a short hosted timeout must surface GATEWAY_SEARCH_TIMEOUT
  // instead of the generic abort string, while standalone backends keep the 45s window.
  const fixture = await startHttpFixture(async () => undefined);
  const config: AppConfig = {
    gateway: fixture.origin,
    model: 'fixture-model',
    maxTurns: 1,
    timeoutMs: 30_000,
    webSearch: { provider: 'model' },
  };
  const started = Date.now();
  try {
    await assert.rejects(
      searchGateway(config, { query: '慢响应端点' }, AbortSignal.timeout(10_000), {
        hostedTimeoutMs: 300,
        disableCache: true,
      }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'GATEWAY_SEARCH_TIMEOUT' &&
        error.status === 504,
    );
    assert.ok(Date.now() - started < 3_000, 'hosted timeout must fire on its own short window');
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});
