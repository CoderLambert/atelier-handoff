/**
 * @file 验证两层联网搜索（SearXNG / Tavily / Brave 独立搜索优先 + Anthropic / Google Gemini / OpenAI Responses / DeepSeek 自动借道兜底）与来源域名过滤。
 * @implementation 以本地合成 HTTP 替身覆盖域名白名单、错误脱敏、独立 0600 搜索密钥存储及 auto 回退优先级。
 * @updated 2026-12-01T06:12:00-06:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { AppConfig } from '../shared/types.js';
import {
  clearGatewaySearchCaches,
  pickLatestGeminiFlashModel,
  searchGateway,
} from '../server/gateway-search.js';
import { createGatewayService } from '../server/modules/gateway/service.js';
import {
  ProviderSecretStore,
  setActiveProviderSecretStore,
} from '../server/modules/providers/secret-store.js';
import { redactSecrets } from '../server/secret-redaction.js';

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
