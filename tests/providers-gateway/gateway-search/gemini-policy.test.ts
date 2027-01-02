/**
 * @file 验证 Gemini Grounding 选型、思考配置回退、来源排序、域名策略与搜索探针。
 * @implementation 覆盖 Gemini Flash 选型、重定向解析与缓存、thinkingConfig 400 回退、flash-lite 降阶、SearXNG 放宽与 LiteLLM 借道、域名偏好/屏蔽策略及 GatewayService.testWebSearch。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseWebSearchDomainInput } from '#shared/providers/providers.js';
import { webSearchConfigSchema, type AppConfig } from '#shared/types.js';
import {
  buildGeminiSearchThinkingConfig,
  clearGatewaySearchCaches,
  pickFastestGeminiSearchModel,
  pickLatestGeminiFlashModel,
  rankSearchSources,
  resolveSearchTarget,
  searchGateway,
} from '#server/modules/gateway/search.js';
import { createGatewayService } from '#server/modules/gateway/service.js';
import { readRequestJson, readRequestText, searchRequest, startHttpFixture } from './helpers.js';

test('pickLatestGeminiFlashModel selects highest-version stable text flash model', () => {
  assert.equal(
    pickLatestGeminiFlashModel([
      'gemini:gemini-2.0-flash',
      'gemini:gemini-2.5-flash-lite',
      'gemini:gemini-2.5-flash',
      'gemini:gemini-3.8-flash-image',
      'gemini:gemini-3.8-flash-preview',
      'gemini:gemini-3.8-flash',
      'gemini:gemini-3.0-flash',
    ]),
    'gemini-3.8-flash',
  );
});

test('searchGateway resolves Google grounding redirects, extracts excerpts, auto-falls back on 404, and caches repeated queries', async () => {
  clearGatewaySearchCaches();
  const requestedModels: string[] = [];
  const fixture = await startHttpFixture(async (req, res) => {
    const url = req.url ?? '';
    await readRequestText(req);

    if (url.startsWith('/v1beta/models') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-2.5-flash',
              displayName: 'Gemini 2.5 Flash',
              supportedGenerationMethods: ['generateContent'],
            },
            {
              name: 'models/gemini-3.8-pro',
              displayName: 'Gemini 3.8 Pro',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        }),
      );
      return;
    }

    const match = /\/models\/([^:]+):generateContent/.exec(url);
    const modelId = match?.[1] ?? 'unknown';
    requestedModels.push(modelId);

    // Simulate deprecated/missing same-gen flash (404) -> must automatically fall back to discovered 2.5-flash
    if (modelId === 'gemini-3.8-flash') {
      res
        .writeHead(404, { 'Content-Type': 'application/json' })
        .end(
          JSON.stringify({ error: { code: 404, message: 'models/gemini-3.8-flash is not found' } }),
        );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: 'Verified snippet from Baidu.' }] },
            finishReason: 'STOP',
            groundingMetadata: {
              groundingChunks: [
                {
                  web: {
                    uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/token-ok',
                    title: 'baike.baidu.com',
                  },
                },
                {
                  web: {
                    uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/token-bad',
                    title: 'evil.example.com',
                  },
                },
              ],
              groundingSupports: [
                {
                  segment: { text: 'Excerpt from official Baidu page' },
                  groundingChunkIndices: [0],
                },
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
      model: 'gemini:gemini-3.8-pro',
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

    const resolveRedirect = async (rawUrl: string) => {
      if (rawUrl.endsWith('/token-ok')) return 'https://baike.baidu.com/item/real-page';
      if (rawUrl.endsWith('/token-bad')) return 'https://evil.example.com/phish';
      return undefined;
    };

    // 1. First call tries derived gemini-3.8-flash (404), falls back to discovered gemini-2.5-flash, resolves redirect & excerpt
    const r1 = await searchGateway(config, searchRequest, AbortSignal.timeout(10_000), {
      resolveRedirect,
    });
    assert.deepEqual(requestedModels, ['gemini-3.8-flash', 'gemini-2.5-flash']);
    assert.deepEqual(r1.sources, [
      {
        url: 'https://baike.baidu.com/item/real-page',
        title: 'baike.baidu.com',
        excerpt: 'Excerpt from official Baidu page',
      },
    ]);

    // 2. Identical query hits 5-minute TTL cache (0 new HTTP requests)
    const r2 = await searchGateway(config, searchRequest, AbortSignal.timeout(10_000), {
      resolveRedirect,
    });
    assert.deepEqual(r2.sources, r1.sources);
    assert.equal(requestedModels.length, 2);

    // 3. New query skips cooled-down 404 gemini-3.8-flash and goes straight to gemini-2.5-flash
    await searchGateway(
      config,
      { query: '另一条新闻', domain: 'baidu.com' },
      AbortSignal.timeout(10_000),
      { resolveRedirect },
    );
    assert.deepEqual(requestedModels, ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash']);
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('searchGateway relaxes SearXNG categories/time_range on empty results and borrows direct Gemini for LiteLLM Gemini models', async () => {
  clearGatewaySearchCaches();
  const searxCalls: Array<{ categories: string | null; timeRange: string | null }> = [];
  const fixture = await startHttpFixture((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/searx/search') {
      const categories = reqUrl.searchParams.get('categories');
      const timeRange = reqUrl.searchParams.get('time_range');
      searxCalls.push({ categories, timeRange });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      // Return empty when categories=news or time_range is present, succeed on relaxed general query
      if (categories || timeRange) {
        res.end(JSON.stringify({ results: [] }));
        return;
      }
      res.end(
        JSON.stringify({
          results: [
            {
              url: 'https://blog.google/technology/ai/gemini-4/',
              title: 'Gemini 4 Announcement',
              content: 'Official Gemini 4 news',
              publishedDate: '2026-11-18',
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  try {
    // 1. SearXNG strict news+year returns empty -> automatically retries without categories/time_range and succeeds
    const r = await searchGateway(
      {
        gateway: '',
        model: 'deepseek-chat',
        managedGateway: false,
        maxTurns: 4,
        timeoutMs: 30_000,
        webSearch: { provider: 'searxng', searxngUrl: `${fixture.origin}/searx` },
      },
      { query: '最新大模型发布 2026', timeRange: 'year', topic: 'news' },
      AbortSignal.timeout(10_000),
    );
    assert.deepEqual(searxCalls, [
      { categories: 'news', timeRange: 'year' },
      { categories: null, timeRange: null },
    ]);
    assert.equal(r.sources.length, 1);
    assert.equal(r.sources[0]?.url, 'https://blog.google/technology/ai/gemini-4/');

    // 2. LiteLLM serving Gemini over anthropic-messages borrows an enabled direct google-gemini provider
    const borrowedTarget = resolveSearchTarget({
      gateway: 'http://127.0.0.1:4000',
      model: 'gemini-3-pro',
      managedGateway: false,
      maxTurns: 4,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'google-direct',
          name: 'Google Gemini',
          enabled: true,
          protocol: 'google-gemini',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          authScheme: 'none',
          discovery: 'google-models',
        },
      ],
    });
    assert.equal(borrowedTarget?.protocol, 'google-gemini');
    assert.equal(borrowedTarget?.providerId, 'google-direct');
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('buildGeminiSearchThinkingConfig picks model-family thinking parameters and retries without thinkingConfig on HTTP 400 rejection', async () => {
  assert.deepEqual(buildGeminiSearchThinkingConfig('gemini-3.6-flash'), {
    thinkingLevel: 'minimal',
  });
  assert.deepEqual(buildGeminiSearchThinkingConfig('gemini-3.8-flash'), {
    thinkingLevel: 'low',
  });
  assert.deepEqual(buildGeminiSearchThinkingConfig('google-gemini:gemini-3.8-pro'), {
    thinkingLevel: 'low',
  });
  assert.deepEqual(buildGeminiSearchThinkingConfig('gemini-4-carbon'), {
    thinkingLevel: 'low',
  });
  assert.deepEqual(buildGeminiSearchThinkingConfig('gemini-2.5-flash'), { thinkingBudget: 0 });
  assert.deepEqual(buildGeminiSearchThinkingConfig('gemini-2.5-pro'), { thinkingLevel: 'low' });
  assert.equal(buildGeminiSearchThinkingConfig('gemini-3.5-flash-lite'), undefined);
  assert.equal(buildGeminiSearchThinkingConfig('gemini-2.0-flash'), undefined);
  assert.equal(buildGeminiSearchThinkingConfig('gemini-flash-latest'), undefined);

  clearGatewaySearchCaches();
  const receivedBodies: Array<Record<string, unknown>> = [];
  let rejectThinkingOnce = false;
  const fixture = await startHttpFixture(async (req, res) => {
    if (req.method === 'GET' && (req.url ?? '').startsWith('/v1beta/models')) {
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ models: [] }));
      return;
    }
    const body = await readRequestJson(req);
    receivedBodies.push(body);
    const genCfg = body.generationConfig as Record<string, unknown> | undefined;
    if (rejectThinkingOnce && genCfg?.thinkingConfig) {
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          error: {
            code: 400,
            message: 'Thinking level LOW is not supported for this model.',
            status: 'INVALID_ARGUMENT',
          },
        }),
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: '- Gemini 3.8 Flash release note.' }] },
            finishReason: 'STOP',
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: 'https://blog.google/gemini', title: 'blog.google' } },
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
      model: 'gemini:gemini-3.8-flash',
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
    const res = await searchGateway(config, { query: 'Gemini 3.8' }, AbortSignal.timeout(10_000));
    assert.equal(res.sources[0]?.url, 'https://blog.google/gemini');
    const firstGenCfg = receivedBodies[0]?.generationConfig as Record<string, unknown> | undefined;
    const firstThinking = firstGenCfg?.thinkingConfig as Record<string, unknown> | undefined;
    assert.equal(firstThinking?.thinkingLevel, 'low');
    assert.equal(firstThinking?.thinkingBudget, undefined);

    // If a model rejects thinkingConfig with HTTP 400, automatically retry without it and remember
    clearGatewaySearchCaches();
    receivedBodies.length = 0;
    rejectThinkingOnce = true;
    const resRetry = await searchGateway(
      config,
      { query: 'Gemini 3.8 retry' },
      AbortSignal.timeout(10_000),
    );
    assert.equal(resRetry.sources[0]?.url, 'https://blog.google/gemini');
    assert.equal(receivedBodies.length, 2);
    const secondGenCfg = receivedBodies[1]?.generationConfig as Record<string, unknown> | undefined;
    assert.equal(secondGenCfg?.thinkingConfig, undefined);

    // Subsequent query skips thinkingConfig immediately (only 1 request)
    await searchGateway(config, { query: 'Gemini 3.8 cached skip' }, AbortSignal.timeout(10_000));
    assert.equal(receivedBodies.length, 3);
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('Gemini search decouples to discovered minimal-thinking flash-lite, merges multi-segment excerpts, and ranks primary sources first', async () => {
  assert.equal(
    pickFastestGeminiSearchModel([
      'gemini:gemini-3.8-flash',
      'gemini:gemini-3.6-flash',
      'gemini:gemini-3.5-flash-lite-tts',
      'gemini:gemini-3.5-flash-lite',
      'gemini:gemini-2.5-flash',
    ]),
    'gemini-3.5-flash-lite',
  );
  assert.equal(
    pickFastestGeminiSearchModel([
      'gemini:gemini-3.8-flash',
      'gemini:gemini-3.6-flash',
      'gemini:gemini-2.5-flash',
    ]),
    'gemini-3.6-flash',
  );

  const ranked = rankSearchSources([
    { url: 'https://www.reddit.com/r/LocalLLaMA/post/1', title: 'reddit.com' },
    { url: 'https://example-blog.test/post', title: 'example-blog.test' },
    { url: 'https://techcrunch.com/2026/11/30/news', title: 'techcrunch.com' },
    { url: 'https://openai.com/index/release', title: 'openai.com' },
  ]);
  assert.deepEqual(
    ranked.map((s) => s.title),
    ['openai.com', 'techcrunch.com', 'example-blog.test', 'reddit.com'],
  );

  clearGatewaySearchCaches();
  const requestedModels: string[] = [];
  const fixture = await startHttpFixture(async (req, res) => {
    const url = req.url ?? '';
    if (req.method === 'GET' && url.startsWith('/v1beta/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-3.8-flash',
              displayName: 'Gemini 3.8 Flash',
              supportedGenerationMethods: ['generateContent'],
            },
            {
              name: 'models/gemini-3.5-flash-lite',
              displayName: 'Gemini 3.5 Flash-Lite',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        }),
      );
      return;
    }
    const match = /\/models\/([^:]+):generateContent/.exec(url);
    requestedModels.push(match?.[1] ?? 'unknown');
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: 'Summary' }] },
            finishReason: 'STOP',
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: 'https://www.reddit.com/r/AI/post/1', title: 'reddit.com' } },
                { web: { uri: 'https://openai.com/index/gpt-6-2', title: 'openai.com' } },
              ],
              groundingSupports: [
                { segment: { text: 'Released on 2026-11-18.' }, groundingChunkIndices: [1] },
                { segment: { text: 'Adds long-horizon reasoning.' }, groundingChunkIndices: [1] },
                { segment: { text: 'Community discussion.' }, groundingChunkIndices: [0] },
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
      model: 'gemini:gemini-3.8-flash',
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
    const res = await searchGateway(
      config,
      { query: 'OpenAI GPT-6.2' },
      AbortSignal.timeout(10_000),
    );
    assert.deepEqual(requestedModels, ['gemini-3.5-flash-lite']);
    assert.deepEqual(res.sources, [
      {
        url: 'https://openai.com/index/gpt-6-2',
        title: 'openai.com',
        excerpt: 'Released on 2026-11-18. Adds long-horizon reasoning.',
      },
      {
        url: 'https://www.reddit.com/r/AI/post/1',
        title: 'reddit.com',
        excerpt: 'Community discussion.',
      },
    ]);
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('preferredDomains boosts matching hosts to top tier and blockedDomains filters across backends and cache keys', async () => {
  clearGatewaySearchCaches();
  assert.deepEqual(parseWebSearchDomainInput('Docs.Python.org, *.example.com；  reuters.com\n'), [
    'Docs.Python.org',
    '*.example.com',
    'reuters.com',
  ]);
  const parsed = webSearchConfigSchema.parse({
    provider: 'searxng',
    preferredDomains: ['Docs.Python.org', '*.example.com.', 'docs.python.org'],
    blockedDomains: ['CSDN.net', 'spam.example.org'],
  });
  assert.deepEqual(parsed.preferredDomains, ['docs.python.org', 'example.com']);
  assert.deepEqual(parsed.blockedDomains, ['csdn.net', 'spam.example.org']);
  assert.equal(
    webSearchConfigSchema.safeParse({ provider: 'auto', blockedDomains: ['not a domain'] }).success,
    false,
  );

  // Unit ranking check: preferred domain beats primary authority and overrides low-signal; blocked domain & subdomains removed
  const ranked = rankSearchSources(
    [
      { url: 'https://openai.com/news', title: 'OpenAI' },
      { url: 'https://sub.custom-lab.org/post', title: 'Custom Lab' },
      { url: 'https://blog.csdn.net/article/123', title: 'CSDN' },
      { url: 'https://reddit.com/r/ml/1', title: 'Reddit' },
    ],
    12,
    {
      preferredDomains: ['custom-lab.org', 'reddit.com'],
      blockedDomains: ['csdn.net'],
    },
  );
  assert.deepEqual(
    ranked.map((s) => s.url),
    ['https://sub.custom-lab.org/post', 'https://reddit.com/r/ml/1', 'https://openai.com/news'],
  );

  // End-to-end SearXNG test with cache key isolation between domain policies
  let searxHits = 0;
  const fixture = await startHttpFixture((_req, res) => {
    searxHits += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        results: [
          { url: 'https://openai.com/index/a', title: 'OpenAI', content: 'Official post' },
          { url: 'https://blog.csdn.net/u/1', title: 'CSDN mirror', content: 'Scraped' },
          { url: 'https://docs.my-org.dev/guide', title: 'MyOrg Guide', content: 'Internal docs' },
        ],
      }),
    );
  });
  const baseWebSearch = {
    provider: 'searxng' as const,
    searxngUrl: fixture.origin,
  };
  const baseConfig: AppConfig = {
    gateway: 'http://127.0.0.1:3001',
    model: 'test-model',
    maxTurns: 4,
    timeoutMs: 30_000,
    webSearch: baseWebSearch,
  };
  try {
    const plain = await searchGateway(
      baseConfig,
      { query: 'policy test' },
      AbortSignal.timeout(5000),
    );
    assert.equal(plain.sources.length, 3);
    assert.equal(searxHits, 1);

    const filtered = await searchGateway(
      {
        ...baseConfig,
        webSearch: {
          ...baseWebSearch,
          preferredDomains: ['my-org.dev'],
          blockedDomains: ['csdn.net'],
        },
      },
      { query: 'policy test' },
      AbortSignal.timeout(5000),
    );
    assert.equal(searxHits, 2);
    assert.deepEqual(
      filtered.sources.map((s) => s.url),
      ['https://docs.my-org.dev/guide', 'https://openai.com/index/a'],
    );
  } finally {
    clearGatewaySearchCaches();
    await fixture.close();
  }
});

test('GatewayService.testWebSearch probes draft config without persisting and redacts secrets on error', async () => {
  clearGatewaySearchCaches();
  let mode: 'ok' | 'fail' = 'ok';
  const fixture = await startHttpFixture((_req, res) => {
    if (mode === 'fail') {
      res
        .writeHead(502, { 'Content-Type': 'text/plain' })
        .end('upstream rejected tvly-super-secret-key');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        results: [
          { url: 'https://openai.com/news', title: 'OpenAI News', content: 'Latest updates' },
        ],
      }),
    );
  });

  let savedConfig: AppConfig = {
    gateway: 'http://127.0.0.1:3001',
    model: 'test-model',
    maxTurns: 4,
    timeoutMs: 30_000,
    webSearch: { provider: 'auto' },
  };
  let setConfigCalls = 0;
  const service = createGatewayService({
    settings: {
      config: () => savedConfig,
      setConfig: (next) => {
        setConfigCalls += 1;
        savedConfig = next;
      },
    },
    nativeExecution: false,
  });

  try {
    const okResult = await service.testWebSearch({
      webSearch: {
        provider: 'searxng',
        searxngUrl: fixture.origin,
      },
    });
    assert.equal(okResult.ok, true);
    assert.equal(okResult.backend, 'searxng');
    assert.equal(okResult.sourceCount, 1);
    assert.equal(typeof okResult.latencyMs, 'number');
    assert.equal(setConfigCalls, 0);

    mode = 'fail';
    const failResult = await service.testWebSearch({
      webSearch: {
        provider: 'searxng',
        searxngUrl: fixture.origin,
      },
      webSearchSecrets: {
        tavily: 'tvly-super-secret-key',
      },
    });
    assert.equal(failResult.ok, false);
    assert.equal(failResult.sourceCount, 0);
    assert.ok(failResult.message);
    assert.ok(!failResult.message.includes('tvly-super-secret-key'));
    assert.equal(setConfigCalls, 0);
  } finally {
    service.dispose();
    clearGatewaySearchCaches();
    await fixture.close();
  }
});
