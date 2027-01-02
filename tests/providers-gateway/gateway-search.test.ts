/**
 * @file 验证两层联网搜索（SearXNG / Tavily / Brave 独立搜索优先 + Anthropic / Google Gemini / OpenAI Responses / DeepSeek 自动借道兜底）与来源域名过滤。
 * @implementation 以本地合成 HTTP 替身覆盖域名白名单、错误脱敏、独立 0600 搜索密钥存储及 auto 回退优先级。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseWebSearchDomainInput } from '../../shared/providers/providers.js';
import { AppError } from '../../shared/errors.js';
import {
  webSearchConfigSchema,
  type AppConfig,
  type ProviderEndpoint,
} from '../../shared/types.js';
import {
  buildGeminiSearchThinkingConfig,
  clearGatewaySearchCaches,
  listHostedSearchProviders,
  pickFastestGeminiSearchModel,
  pickLatestGeminiFlashModel,
  rankSearchSources,
  resolveSearchTarget,
  searchGateway,
} from '../../server/modules/gateway/search.js';
import { createGatewayService } from '../../server/modules/gateway/service.js';
import {
  ProviderSecretStore,
  setActiveProviderSecretStore,
} from '../../server/modules/providers/secret-store.js';
import { redactSecrets } from '../../server/infra/tools/secret-redaction.js';

const searchRequest = { query: '今天新闻', domain: 'baidu.com' };

test('Shunt search uses the current model and keeps only structured citations from the requested site', async () => {
  const requests: unknown[] = [];
  let available = true;
  const fixture = createServer(async (req, res) => {
    const data: Buffer[] = [];
    for await (const chunk of req) data.push(Buffer.from(chunk));
    requests.push({ path: req.url, body: JSON.parse(Buffer.concat(data).toString()) });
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  try {
    const address = fixture.address();
    assert.ok(address && typeof address === 'object');
    const config: AppConfig = {
      gateway: `http://127.0.0.1:${address.port}`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway routes google-gemini to native googleSearch and filters domains strictly', async () => {
  let receivedBody: Record<string, unknown> | undefined;
  const fixture = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    receivedBody = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  try {
    const addr = fixture.address();
    assert.ok(addr && typeof addr === 'object');
    const config: AppConfig = {
      gateway: `http://127.0.0.1:${addr.port}/v1beta`,
      model: 'gemini:gemini-2.5-flash',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'gemini',
          name: 'Google Gemini',
          enabled: true,
          protocol: 'google-gemini',
          baseUrl: `http://127.0.0.1:${addr.port}/v1beta`,
          authScheme: 'none',
          discovery: 'google-models',
        },
      ],
    };
    const result = await searchGateway(config, searchRequest, AbortSignal.timeout(10_000));
    assert.deepEqual(result.sources, [{ url: 'https://news.baidu.com/top', title: 'Baidu News' }]);
    assert.ok(JSON.stringify(receivedBody).includes('googleSearch'));
  } finally {
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway routes openai-responses to native webSearch and borrows search provider for DeepSeek', async () => {
  const openAiHits: string[] = [];
  const fixture = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    openAiHits.push(`${req.url ?? ''}:${Buffer.concat(chunks).toString()}`);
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  try {
    const addr = fixture.address();
    assert.ok(addr && typeof addr === 'object');

    const openAiConfig: AppConfig = {
      gateway: `http://127.0.0.1:${addr.port}/v1`,
      model: 'openai:gpt-4.1-mini',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'openai',
          name: 'OpenAI',
          enabled: true,
          protocol: 'openai-responses',
          baseUrl: `http://127.0.0.1:${addr.port}/v1`,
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
          baseUrl: `http://127.0.0.1:${addr.port}/v1`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway supports SearXNG, Tavily, and Brave with domain whitelist, error redaction, and auto priority fallback', async () => {
  const hits: string[] = [];
  let failTavilyWithSecret = false;
  let failBraveWithSecret = false;
  const tavilySecret = 'tvly-secret-token-998877';
  const braveSecret = 'BSA-secret-token-665544';

  const fixture = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bodyText = Buffer.concat(chunks).toString();

    if (url.pathname === '/searxng/search') {
      hits.push(`searxng:${url.searchParams.get('q')}:${url.searchParams.get('format')}`);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          results: [
            {
              url: 'https://news.baidu.com/searx',
              title: 'SearXNG Baidu',
              content: 'Local searxng snippet',
            },
            { url: 'https://evil-baidu.com/phish', title: 'Blocked' },
            { url: 'javascript:alert(1)', title: 'Bad proto' },
          ],
        }),
      );
      return;
    }

    if (url.pathname === '/tavily/search') {
      hits.push(`tavily:${req.headers.authorization ?? ''}:${bodyText}`);
      if (failTavilyWithSecret) {
        res
          .writeHead(401, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ error: { message: `Invalid key ${tavilySecret}` } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          results: [
            {
              url: 'https://tieba.baidu.com/p/123',
              title: 'Tavily Baidu',
              content: 'Tavily snippet',
            },
            { url: 'https://notbaidu.com/x', title: 'Blocked' },
          ],
        }),
      );
      return;
    }

    if (url.pathname === '/brave/search') {
      hits.push(
        `brave:${req.headers['x-subscription-token'] ?? ''}:${url.searchParams.get('q')}:${url.searchParams.get('count')}`,
      );
      if (failBraveWithSecret) {
        res
          .writeHead(403, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ message: `Token ${braveSecret} rejected` }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          web: {
            results: [
              {
                url: 'https://zhidao.baidu.com/question/1',
                title: 'Brave Baidu',
                description: 'Brave snippet',
              },
              { url: 'https://baidu.com.attacker.test/', title: 'Blocked' },
            ],
          },
        }),
      );
      return;
    }

    if (url.pathname === '/v1/messages') {
      hits.push('model-anthropic');
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          content: [
            { type: 'server_tool_use', name: 'web_search' },
            {
              type: 'web_search_tool_result',
              content: [{ url: 'https://baike.baidu.com/fallback', title: 'Model Fallback' }],
            },
          ],
        }),
      );
      return;
    }

    res.writeHead(404).end();
  });

  const secretDir = await mkdtemp(join(tmpdir(), 'atelier-websearch-secrets-'));
  const secretStore = new ProviderSecretStore(secretDir);
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));

  try {
    const addr = fixture.address();
    assert.ok(addr && typeof addr === 'object');
    const origin = `http://127.0.0.1:${addr.port}`;
    const endpoints = {
      tavilyEndpoint: `${origin}/tavily/search`,
      braveEndpoint: `${origin}/brave/search`,
    };

    // Save Tavily & Brave keys through GatewayService to verify 0600 store, redaction, and prune safety
    let savedConfig: AppConfig = {
      gateway: origin,
      model: 'fixture-model',
      maxTurns: 1,
      timeoutMs: 30_000,
    };
    const gateway = createGatewayService({
      settings: {
        config: () => savedConfig,
        setConfig: (next) => {
          savedConfig = next;
        },
      },
      nativeExecution: false,
      providerSecrets: secretStore,
    });
    gateway.update({
      webSearch: { provider: 'auto', searxngUrl: `${origin}/searxng` },
      webSearchSecrets: { tavily: tavilySecret, brave: braveSecret },
    });
    // Keys must never appear in AppConfig and must be auto-redacted
    assert.equal(JSON.stringify(savedConfig).includes(tavilySecret), false);
    assert.equal(JSON.stringify(savedConfig).includes(braveSecret), false);
    assert.equal(
      redactSecrets(`leaked ${tavilySecret}`, 'diagnostic').includes(tavilySecret),
      false,
    );
    assert.equal(redactSecrets(`leaked ${braveSecret}`, 'diagnostic').includes(braveSecret), false);

    // Updating providers must NOT prune webSearchSecrets
    gateway.update({ providers: [] });
    const info = await gateway.configInfo();
    assert.deepEqual(info.webSearchSecrets, { tavily: true, brave: true });

    // 1. Auto priority #1: SearXNG wins over Tavily, Brave, and model-hosted
    const r1 = await searchGateway(
      savedConfig,
      searchRequest,
      AbortSignal.timeout(10_000),
      endpoints,
    );
    assert.deepEqual(r1.sources, [
      {
        url: 'https://news.baidu.com/searx',
        title: 'SearXNG Baidu',
        excerpt: 'Local searxng snippet',
      },
    ]);
    assert.equal(hits.at(-1), 'searxng:site:baidu.com 今天新闻:json');

    // 2. Auto priority #2: Removing searxngUrl falls through to Tavily
    const r2 = await searchGateway(
      { ...savedConfig, webSearch: { provider: 'auto' } },
      searchRequest,
      AbortSignal.timeout(10_000),
      endpoints,
    );
    assert.deepEqual(r2.sources, [
      { url: 'https://tieba.baidu.com/p/123', title: 'Tavily Baidu', excerpt: 'Tavily snippet' },
    ]);
    assert.match(hits.at(-1) ?? '', /"search_depth":"basic"/);
    assert.match(hits.at(-1) ?? '', /"include_domains":\["baidu.com"\]/);

    // 3. Tavily error redacts API key
    clearGatewaySearchCaches();
    failTavilyWithSecret = true;
    await assert.rejects(
      searchGateway(
        { ...savedConfig, webSearch: { provider: 'tavily' } },
        searchRequest,
        AbortSignal.timeout(10_000),
        endpoints,
      ),
      (err: unknown) => err instanceof Error && !err.message.includes(tavilySecret),
    );
    failTavilyWithSecret = false;

    // 4. Auto priority #3: Clearing Tavily falls through to Brave
    gateway.update({ webSearchSecrets: { tavily: null } });
    const r3 = await searchGateway(
      { ...savedConfig, webSearch: { provider: 'auto' } },
      searchRequest,
      AbortSignal.timeout(10_000),
      endpoints,
    );
    assert.deepEqual(r3.sources, [
      {
        url: 'https://zhidao.baidu.com/question/1',
        title: 'Brave Baidu',
        excerpt: 'Brave snippet',
      },
    ]);
    assert.match(hits.at(-1) ?? '', /^brave:BSA-secret-token-665544:site:baidu.com 今天新闻:10$/u);

    // 5. Brave error redacts API key
    clearGatewaySearchCaches();
    failBraveWithSecret = true;
    await assert.rejects(
      searchGateway(
        { ...savedConfig, webSearch: { provider: 'brave' } },
        searchRequest,
        AbortSignal.timeout(10_000),
        endpoints,
      ),
      (err: unknown) => err instanceof Error && !err.message.includes(braveSecret),
    );
    failBraveWithSecret = false;

    // 6. Explicit 'model' mode skips standalone backends even when Brave is configured
    const r4 = await searchGateway(
      { ...savedConfig, webSearch: { provider: 'model' } },
      searchRequest,
      AbortSignal.timeout(10_000),
      endpoints,
    );
    assert.deepEqual(r4.sources, [
      { url: 'https://baike.baidu.com/fallback', title: 'Model Fallback' },
    ]);
    assert.equal(hits.at(-1), 'model-anthropic');

    // 7. Auto priority #4: Clearing Brave too falls back to model-hosted search
    clearGatewaySearchCaches();
    gateway.update({ webSearchSecrets: { brave: null } });
    const r5 = await searchGateway(
      { ...savedConfig, webSearch: { provider: 'auto' } },
      searchRequest,
      AbortSignal.timeout(10_000),
      endpoints,
    );
    assert.deepEqual(r5.sources, [
      { url: 'https://baike.baidu.com/fallback', title: 'Model Fallback' },
    ]);

    // 8. Remote non-HTTPS SearXNG URL is rejected
    await assert.rejects(
      searchGateway(
        {
          ...savedConfig,
          webSearch: { provider: 'searxng', searxngUrl: 'http://searx.example.com' },
        },
        searchRequest,
        AbortSignal.timeout(10_000),
      ),
      /HTTPS/u,
    );
  } finally {
    secretStore.dispose();
    setActiveProviderSecretStore(null);
    await rm(secretDir, { recursive: true, force: true });
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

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
  const fixture = createServer(async (req, res) => {
    const url = req.url ?? '';
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));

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

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  try {
    const addr = fixture.address();
    assert.ok(addr && typeof addr === 'object');
    const config: AppConfig = {
      gateway: `http://127.0.0.1:${addr.port}/v1beta`,
      model: 'gemini:gemini-3.8-pro',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'gemini',
          name: 'Google Gemini',
          enabled: true,
          protocol: 'google-gemini',
          baseUrl: `http://127.0.0.1:${addr.port}/v1beta`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway supports open-web search without domain, forwards timeRange, and preserves publishedDate and searchedAt', async () => {
  clearGatewaySearchCaches();
  const seen: {
    searxQuery?: string;
    searxRange?: string;
    tavilyBody?: Record<string, unknown>;
    braveQuery?: string;
    braveFreshness?: string;
  } = {};
  const fixture = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/searx/search') {
      seen.searxQuery = reqUrl.searchParams.get('q') ?? undefined;
      seen.searxRange = reqUrl.searchParams.get('time_range') ?? undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            {
              url: 'https://openai.com/index/news',
              title: 'OpenAI News',
              content: 'Latest release notes',
              publishedDate: '2026-11-28T10:00:00Z',
            },
            {
              url: 'https://blog.google/technology/ai/',
              title: 'Google AI Blog',
              content: 'Gemini update',
              pubdate: '2026-11-20',
            },
          ],
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/tavily/search') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      seen.tavilyBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<
        string,
        unknown
      >;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            {
              url: 'https://www.anthropic.com/news/release',
              title: 'Anthropic Release',
              content: 'Model launch details',
              published_date: '2026-11-15',
            },
          ],
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/brave/search') {
      seen.braveQuery = reqUrl.searchParams.get('q') ?? undefined;
      seen.braveFreshness = reqUrl.searchParams.get('freshness') ?? undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          web: {
            results: [
              {
                url: 'https://github.com/org/repo',
                title: 'Repo Release',
                description: 'Open source model weights',
                page_age: '2026-11-25T08:00:00',
              },
            ],
          },
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', () => resolve()));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');

  const prevTavily = process.env.TAVILY_API_KEY;
  const prevBrave = process.env.BRAVE_SEARCH_API_KEY;
  process.env.TAVILY_API_KEY = 'tvly-openweb-test';
  process.env.BRAVE_SEARCH_API_KEY = 'BSA-openweb-test';

  const baseConfig: AppConfig = {
    gateway: '',
    model: 'deepseek-chat',
    managedGateway: false,
    maxTurns: 4,
    timeoutMs: 30_000,
  };

  try {
    // 1. SearXNG open-web search (domain omitted, timeRange: 'month')
    const rSearx = await searchGateway(
      {
        ...baseConfig,
        webSearch: { provider: 'searxng', searxngUrl: `http://127.0.0.1:${addr.port}/searx` },
      },
      { query: 'LLM news 2026', timeRange: 'month' },
      AbortSignal.timeout(10_000),
    );
    assert.equal(seen.searxQuery, 'LLM news 2026');
    assert.equal(seen.searxRange, 'month');
    assert.match(rSearx.searchedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(rSearx.domain, undefined);
    assert.equal(rSearx.timeRange, 'month');
    assert.deepEqual(rSearx.sources, [
      {
        url: 'https://openai.com/index/news',
        title: 'OpenAI News',
        excerpt: 'Latest release notes',
        publishedDate: '2026-11-28T10:00:00Z',
      },
      {
        url: 'https://blog.google/technology/ai/',
        title: 'Google AI Blog',
        excerpt: 'Gemini update',
        publishedDate: '2026-11-20',
      },
    ]);

    // 2. Tavily open-web search with empty-string domain normalized to open-web + timeRange: 'week'
    const rTavily = await searchGateway(
      { ...baseConfig, webSearch: { provider: 'tavily' } },
      { query: 'AI release 2026', domain: '' as unknown as undefined, timeRange: 'week' },
      AbortSignal.timeout(10_000),
      { tavilyEndpoint: `http://127.0.0.1:${addr.port}/tavily/search` },
    );
    assert.equal(seen.tavilyBody?.include_domains, undefined);
    assert.equal(seen.tavilyBody?.time_range, 'week');
    assert.deepEqual(rTavily.sources, [
      {
        url: 'https://www.anthropic.com/news/release',
        title: 'Anthropic Release',
        excerpt: 'Model launch details',
        publishedDate: '2026-11-15',
      },
    ]);

    // 3. Brave open-web search maps timeRange: 'day' -> freshness: 'pd' and preserves page_age
    const rBrave = await searchGateway(
      { ...baseConfig, webSearch: { provider: 'brave' } },
      { query: 'open weights 2026', timeRange: 'day' },
      AbortSignal.timeout(10_000),
      { braveEndpoint: `http://127.0.0.1:${addr.port}/brave/search` },
    );
    assert.equal(seen.braveQuery, 'open weights 2026');
    assert.equal(seen.braveFreshness, 'pd');
    assert.deepEqual(rBrave.sources, [
      {
        url: 'https://github.com/org/repo',
        title: 'Repo Release',
        excerpt: 'Open source model weights',
        publishedDate: '2026-11-25T08:00:00',
      },
    ]);
  } finally {
    clearGatewaySearchCaches();
    if (prevTavily === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = prevTavily;
    if (prevBrave === undefined) delete process.env.BRAVE_SEARCH_API_KEY;
    else process.env.BRAVE_SEARCH_API_KEY = prevBrave;
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway auto-enables news topic for day/week and falls back when SearXNG fails or returns empty in auto mode', async () => {
  clearGatewaySearchCaches();
  let searxMode: 'empty' | 'error' = 'empty';
  const seen: { searxCategories: Array<string | undefined>; tavilyTopic?: string } = {
    searxCategories: [],
  };

  const fixture = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/searx/search') {
      seen.searxCategories.push(reqUrl.searchParams.get('categories') ?? undefined);
      if (searxMode === 'error') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'rate limited' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [],
          unresponsive_engines: [
            ['google', 'CAPTCHA'],
            ['bing', 'timeout'],
          ],
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/tavily/search') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      seen.tavilyTopic = typeof body.topic === 'string' ? body.topic : undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            {
              url: 'https://openai.com/index/gpt-6-2',
              title: 'GPT-6.2 Launch',
              content: 'Official launch details',
              published_date: '2026-11-17',
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', () => resolve()));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');

  const prevTavily = process.env.TAVILY_API_KEY;
  process.env.TAVILY_API_KEY = 'tvly-fallback-test';
  const config: AppConfig = {
    gateway: '',
    model: 'deepseek-chat',
    managedGateway: false,
    maxTurns: 4,
    timeoutMs: 30_000,
    webSearch: {
      provider: 'auto',
      searxngUrl: `http://127.0.0.1:${addr.port}/searx`,
    },
  };

  try {
    // 1. SearXNG returns 0 results (unresponsive_engines) -> auto falls back to Tavily with topic='news' (inferred from timeRange='week')
    const r1 = await searchGateway(
      config,
      { query: 'AI news 2026', timeRange: 'week' },
      AbortSignal.timeout(10_000),
      { tavilyEndpoint: `http://127.0.0.1:${addr.port}/tavily/search` },
    );
    assert.deepEqual(seen.searxCategories, ['news', undefined]);
    assert.equal(seen.tavilyTopic, 'news');
    assert.equal(r1.topic, 'news');
    assert.equal(r1.sources[0]?.url, 'https://openai.com/index/gpt-6-2');

    // 2. SearXNG throws 503 -> auto falls back cleanly to Tavily
    clearGatewaySearchCaches();
    searxMode = 'error';
    const r2 = await searchGateway(
      config,
      { query: 'AI news 2026 error test', topic: 'news' },
      AbortSignal.timeout(10_000),
      { tavilyEndpoint: `http://127.0.0.1:${addr.port}/tavily/search` },
    );
    assert.equal(r2.sources[0]?.title, 'GPT-6.2 Launch');
  } finally {
    clearGatewaySearchCaches();
    if (prevTavily === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = prevTavily;
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway relaxes SearXNG categories/time_range on empty results and borrows direct Gemini for LiteLLM Gemini models', async () => {
  clearGatewaySearchCaches();
  const searxCalls: Array<{ categories: string | null; timeRange: string | null }> = [];
  const fixture = createServer((req, res) => {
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

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', () => resolve()));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');

  try {
    // 1. SearXNG strict news+year returns empty -> automatically retries without categories/time_range and succeeds
    const r = await searchGateway(
      {
        gateway: '',
        model: 'deepseek-chat',
        managedGateway: false,
        maxTurns: 4,
        timeoutMs: 30_000,
        webSearch: { provider: 'searxng', searxngUrl: `http://127.0.0.1:${addr.port}/searx` },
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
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
  const fixture = createServer(async (req, res) => {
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${addr.port}`,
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
    const failingFixture = createServer(async (_req, response) => {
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
    await new Promise<void>((resolve) => failingFixture.listen(0, '127.0.0.1', resolve));
    const failingAddr = failingFixture.address();
    assert.ok(failingAddr && typeof failingAddr === 'object');
    await assert.rejects(
      searchGateway(
        { ...config, gateway: `http://127.0.0.1:${failingAddr.port}` },
        { query: '无结果查询' },
        AbortSignal.timeout(10_000),
        { disableCache: true },
      ),
      (error: unknown) => error instanceof AppError && error.code === 'GATEWAY_SEARCH_FAILED',
    );
    failingFixture.closeAllConnections();
    await new Promise<void>((resolve) => failingFixture.close(() => resolve()));
  } finally {
    clearGatewaySearchCaches();
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('model override applies to the implicit Anthropic hosted-search path', async () => {
  const seenBodies: Array<Record<string, unknown>> = [];
  const fixture = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/messages') {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    seenBodies.push(JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>);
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${addr.port}`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('Anthropic SSE hosted search resolves when the tool-result block arrives and skips the summary', async () => {
  const sseEvent = (data: unknown) => `event: message\ndata: ${JSON.stringify(data)}\n\n`;
  let aborted = false;
  const fixture = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/messages') {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()) as { stream?: boolean };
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${addr.port}`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('model-hosted search uses its own longer timeout and reports a dedicated timeout error', async () => {
  // The fixture never responds; a short hosted timeout must surface GATEWAY_SEARCH_TIMEOUT
  // instead of the generic abort string, while standalone backends keep the 45s window.
  const fixture = createServer(async () => undefined);
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${addr.port}`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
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
  const fixture = createServer(async (req, res) => {
    if (req.method === 'GET' && (req.url ?? '').startsWith('/v1beta/models')) {
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ models: [] }));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  try {
    const addr = fixture.address();
    assert.ok(addr && typeof addr === 'object');
    const config: AppConfig = {
      gateway: `http://127.0.0.1:${addr.port}/v1beta`,
      model: 'gemini:gemini-3.8-flash',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'gemini',
          name: 'Google Gemini',
          enabled: true,
          protocol: 'google-gemini',
          baseUrl: `http://127.0.0.1:${addr.port}/v1beta`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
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
  const fixture = createServer(async (req, res) => {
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

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  try {
    const addr = fixture.address();
    assert.ok(addr && typeof addr === 'object');
    const config: AppConfig = {
      gateway: `http://127.0.0.1:${addr.port}/v1beta`,
      model: 'gemini:gemini-3.8-flash',
      maxTurns: 1,
      timeoutMs: 30_000,
      providers: [
        {
          id: 'gemini',
          name: 'Google Gemini',
          enabled: true,
          protocol: 'google-gemini',
          baseUrl: `http://127.0.0.1:${addr.port}/v1beta`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('auto mode cools down failed backends and falls back from Tavily/Brave failures to model-hosted search', async () => {
  clearGatewaySearchCaches();
  const hits: string[] = [];
  const fixture = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/searx/search') {
      hits.push('searxng');
      res
        .writeHead(503, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: 'down' }));
      return;
    }
    if (reqUrl.pathname === '/tavily/search') {
      hits.push('tavily');
      res
        .writeHead(429, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: { message: 'quota exceeded' } }));
      return;
    }
    if (reqUrl.pathname === '/v1/messages') {
      hits.push('model');
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          content: [
            { type: 'server_tool_use', name: 'web_search' },
            {
              type: 'web_search_tool_result',
              content: [{ url: 'https://openai.com/news', title: 'OpenAI News' }],
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');
  const origin = `http://127.0.0.1:${addr.port}`;
  const prevTavily = process.env.TAVILY_API_KEY;
  process.env.TAVILY_API_KEY = 'tvly-cooldown-test';

  try {
    const config: AppConfig = {
      gateway: origin,
      model: 'fixture-model',
      maxTurns: 1,
      timeoutMs: 30_000,
      webSearch: {
        provider: 'auto',
        searxngUrl: `${origin}/searx`,
      },
    };
    const opts = { tavilyEndpoint: `${origin}/tavily/search` };

    // First query: SearXNG 503 -> Tavily 429 -> falls back to model-hosted search
    const r1 = await searchGateway(
      config,
      { query: 'first query' },
      AbortSignal.timeout(10_000),
      opts,
    );
    assert.equal(r1.sources[0]?.url, 'https://openai.com/news');
    assert.deepEqual(hits, ['searxng', 'tavily', 'model']);

    // Second query: both SearXNG and Tavily are on cooldown -> goes straight to model-hosted search
    const r2 = await searchGateway(
      config,
      { query: 'second query' },
      AbortSignal.timeout(10_000),
      opts,
    );
    assert.equal(r2.sources[0]?.url, 'https://openai.com/news');
    assert.deepEqual(hits, ['searxng', 'tavily', 'model', 'model']);
  } finally {
    clearGatewaySearchCaches();
    if (prevTavily === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = prevTavily;
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway supplements sparse open-web SearXNG results, coalesces concurrent calls, and populates diagnostics', async () => {
  clearGatewaySearchCaches();
  let searxHits = 0;
  let tavilyHits = 0;

  const fixture = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/searx/search') {
      searxHits += 1;
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              {
                url: 'https://example.org/sparse-hit',
                title: 'Sparse Hit',
                content: 'Only one result from SearXNG',
              },
            ],
          }),
        );
      }, 50);
      return;
    }
    if (reqUrl.pathname === '/tavily/search') {
      tavilyHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            {
              url: 'https://example.org/sparse-hit',
              title: 'Sparse Hit',
              content: 'Duplicate with date',
              published_date: '2026-11-27',
            },
            {
              url: 'https://openai.com/index/update',
              title: 'OpenAI Official Update',
              content: 'Authoritative announcement',
              published_date: '2026-11-29',
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', () => resolve()));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');

  const prevTavily = process.env.TAVILY_API_KEY;
  process.env.TAVILY_API_KEY = 'tvly-coalesce-test';
  const config: AppConfig = {
    gateway: '',
    model: 'deepseek-chat',
    managedGateway: false,
    maxTurns: 4,
    timeoutMs: 30_000,
    webSearch: {
      provider: 'auto',
      searxngUrl: `http://127.0.0.1:${addr.port}/searx`,
    },
  };

  try {
    // 1. Concurrent identical open-web queries coalesce SearXNG + supplement sparse (<3) hit with Tavily
    const abortA = new AbortController();
    const pA = searchGateway(config, { query: 'AI release 2026' }, abortA.signal, {
      tavilyEndpoint: `http://127.0.0.1:${addr.port}/tavily/search`,
    });
    const pB = searchGateway(config, { query: 'AI release 2026' }, AbortSignal.timeout(10_000), {
      tavilyEndpoint: `http://127.0.0.1:${addr.port}/tavily/search`,
    });
    abortA.abort();
    await assert.rejects(pA);
    const resB = await pB;

    assert.equal(searxHits, 1);
    assert.equal(tavilyHits, 1);
    assert.equal(resB.sources.length, 2);
    assert.equal(resB.sources[0]?.url, 'https://openai.com/index/update');
    assert.equal(resB.sources[1]?.publishedDate, '2026-11-27');
    assert.deepEqual(resB.diagnostics, {
      backend: 'searxng',
      cached: false,
      supplementedBy: 'tavily',
    });

    // 2. Subsequent Tavily direct query hits cache with cached: true
    const cachedTavily = await searchGateway(
      { ...config, webSearch: { provider: 'tavily' } },
      { query: 'AI release 2026' },
      AbortSignal.timeout(10_000),
      { tavilyEndpoint: `http://127.0.0.1:${addr.port}/tavily/search` },
    );
    assert.equal(tavilyHits, 1);
    assert.deepEqual(cachedTavily.diagnostics, {
      backend: 'tavily',
      cached: true,
    });
  } finally {
    clearGatewaySearchCaches();
    if (prevTavily === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = prevTavily;
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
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
  const fixture = createServer((req, res) => {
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');
  const baseConfig: AppConfig = {
    gateway: 'http://127.0.0.1:3001',
    model: 'test-model',
    maxTurns: 4,
    timeoutMs: 30_000,
    webSearch: {
      provider: 'searxng',
      searxngUrl: `http://127.0.0.1:${addr.port}`,
    },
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
          ...baseConfig.webSearch!,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('GatewayService.testWebSearch probes draft config without persisting and redacts secrets on error', async () => {
  clearGatewaySearchCaches();
  let mode: 'ok' | 'fail' = 'ok';
  const fixture = createServer((req, res) => {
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
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');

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
        searxngUrl: `http://127.0.0.1:${addr.port}`,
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
        searxngUrl: `http://127.0.0.1:${addr.port}`,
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
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});

test('searchGateway sets language=zh-CN for CJK SearXNG queries, relaxes to all, surfaces unresponsive_engines, and caps concurrency to 2', async () => {
  clearGatewaySearchCaches();
  const seenParams: Array<{
    q: string | null;
    language: string | null;
    categories: string | null;
  }> = [];
  let active = 0;
  let maxActive = 0;

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/searx/search') {
      const q = url.searchParams.get('q');
      const language = url.searchParams.get('language');
      const categories = url.searchParams.get('categories');
      seenParams.push({ q, language, categories });
      active += 1;
      maxActive = Math.max(maxActive, active);
      setTimeout(() => {
        active -= 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (q === 'DeepSeek 最新模型') {
          if (language === 'zh-CN') {
            res.end(
              JSON.stringify({
                results: [],
                unresponsive_engines: [
                  ['google', 'too many requests'],
                  ['baidu', 'timeout'],
                ],
              }),
            );
            return;
          }
          res.end(
            JSON.stringify({
              results: [
                {
                  url: 'https://deepseek.com/news/v4',
                  title: 'DeepSeek V4',
                  content: 'Relaxed fallback hit',
                },
              ],
              unresponsive_engines: [['google', 'too many requests']],
            }),
          );
          return;
        }
        if (q === '空结果测试') {
          res.end(
            JSON.stringify({
              results: [],
              unresponsive_engines: [
                ['google', 'captcha'],
                ['bing', 'timeout'],
              ],
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            results: [
              {
                url: `https://example.com/${encodeURIComponent(q ?? '')}`,
                title: `Result for ${q}`,
                content: 'ok',
              },
            ],
          }),
        );
      }, 40);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const config: Parameters<typeof searchGateway>[0] = {
    gateway: '',
    model: 'deepseek-chat',
    managedGateway: false,
    maxTurns: 4,
    timeoutMs: 30_000,
    webSearch: {
      provider: 'searxng',
      searxngUrl: `http://127.0.0.1:${addr.port}/searx`,
    },
  };

  try {
    // 1. CJK query starts with language=zh-CN and relaxes to language=all on empty results
    const relaxed = await searchGateway(
      config,
      { query: 'DeepSeek 最新模型', topic: 'news' },
      new AbortController().signal,
      { disableCache: true },
    );
    assert.equal(relaxed.sources.length, 1);
    assert.equal(relaxed.sources[0]?.url, 'https://deepseek.com/news/v4');
    assert.deepEqual(relaxed.diagnostics?.unresponsiveEngines, ['google: too many requests']);
    assert.deepEqual(seenParams.slice(0, 2), [
      { q: 'DeepSeek 最新模型', language: 'zh-CN', categories: 'news' },
      { q: 'DeepSeek 最新模型', language: 'all', categories: null },
    ]);

    // 2. Empty result surfaces unresponsive_engines in message and diagnostics
    const empty = await searchGateway(
      config,
      { query: '空结果测试' },
      new AbortController().signal,
      { disableCache: true },
    );
    assert.equal(empty.sources.length, 0);
    assert.deepEqual(empty.diagnostics?.unresponsiveEngines, ['google: captcha', 'bing: timeout']);
    assert.match(empty.message ?? '', /google: captcha/);
    assert.match(empty.message ?? '', /bing: timeout/);

    // 3. 4 concurrent English queries to the same SearXNG origin are capped at 2 in-flight
    maxActive = 0;
    const batch = await Promise.all([
      searchGateway(config, { query: 'alpha' }, new AbortController().signal, {
        disableCache: true,
      }),
      searchGateway(config, { query: 'beta' }, new AbortController().signal, {
        disableCache: true,
      }),
      searchGateway(config, { query: 'gamma' }, new AbortController().signal, {
        disableCache: true,
      }),
      searchGateway(config, { query: 'delta' }, new AbortController().signal, {
        disableCache: true,
      }),
    ]);
    assert.equal(
      batch.every((item) => item.sources.length === 1),
      true,
    );
    assert.ok(maxActive <= 2, `expected max concurrent SearXNG requests <= 2, got ${maxActive}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
