/**
 * @file 验证 SearXNG / Tavily / Brave 独立搜索后端、自动回退、冷却、去重合并与并发限流。
 * @implementation 覆盖域名白名单、0600 密钥存储脱敏、开放全网时间范围、新闻主题回退、失败后端冷却、稀疏补全、并发合并及中文语言放宽限流。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { AppConfig } from '#shared/types.js';
import { clearGatewaySearchCaches, searchGateway } from '#server/modules/gateway/search.js';
import { createGatewayService } from '#server/modules/gateway/service.js';
import {
  ProviderSecretStore,
  setActiveProviderSecretStore,
} from '#server/modules/providers/secret-store.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { readRequestJson, readRequestText, searchRequest, startHttpFixture } from './helpers.js';

test('searchGateway supports SearXNG, Tavily, and Brave with domain whitelist, error redaction, and auto priority fallback', async () => {
  const hits: string[] = [];
  let failTavilyWithSecret = false;
  let failBraveWithSecret = false;
  const tavilySecret = 'tvly-secret-token-998877';
  const braveSecret = 'BSA-secret-token-665544';

  const fixture = await startHttpFixture(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const bodyText = await readRequestText(req);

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

  try {
    const { origin } = fixture;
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
    await fixture.close();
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
  const fixture = await startHttpFixture(async (req, res) => {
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
      seen.tavilyBody = await readRequestJson(req);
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
        webSearch: { provider: 'searxng', searxngUrl: `${fixture.origin}/searx` },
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
    const emptyDomainInput: Parameters<typeof searchGateway>[1] = {
      query: 'AI release 2026',
      domain: '',
      timeRange: 'week',
    };
    const rTavily = await searchGateway(
      { ...baseConfig, webSearch: { provider: 'tavily' } },
      emptyDomainInput,
      AbortSignal.timeout(10_000),
      { tavilyEndpoint: `${fixture.origin}/tavily/search` },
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
      { braveEndpoint: `${fixture.origin}/brave/search` },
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
    await fixture.close();
  }
});

test('searchGateway auto-enables news topic for day/week and falls back when SearXNG fails or returns empty in auto mode', async () => {
  clearGatewaySearchCaches();
  let searxMode: 'empty' | 'error' = 'empty';
  const seen: { searxCategories: Array<string | undefined>; tavilyTopic?: string } = {
    searxCategories: [],
  };

  const fixture = await startHttpFixture(async (req, res) => {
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
      const body = await readRequestJson(req);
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
      searxngUrl: `${fixture.origin}/searx`,
    },
  };

  try {
    // 1. SearXNG returns 0 results (unresponsive_engines) -> auto falls back to Tavily with topic='news' (inferred from timeRange='week')
    const r1 = await searchGateway(
      config,
      { query: 'AI news 2026', timeRange: 'week' },
      AbortSignal.timeout(10_000),
      { tavilyEndpoint: `${fixture.origin}/tavily/search` },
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
      { tavilyEndpoint: `${fixture.origin}/tavily/search` },
    );
    assert.equal(r2.sources[0]?.title, 'GPT-6.2 Launch');
  } finally {
    clearGatewaySearchCaches();
    if (prevTavily === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = prevTavily;
    await fixture.close();
  }
});

test('auto mode cools down failed backends and falls back from Tavily/Brave failures to model-hosted search', async () => {
  clearGatewaySearchCaches();
  const hits: string[] = [];
  const fixture = await startHttpFixture(async (req, res) => {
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

  const { origin } = fixture;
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
    await fixture.close();
  }
});

test('searchGateway supplements sparse open-web SearXNG results, coalesces concurrent calls, and populates diagnostics', async () => {
  clearGatewaySearchCaches();
  let searxHits = 0;
  let tavilyHits = 0;

  const fixture = await startHttpFixture(async (req, res) => {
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
      searxngUrl: `${fixture.origin}/searx`,
    },
  };

  try {
    // 1. Concurrent identical open-web queries coalesce SearXNG + supplement sparse (<3) hit with Tavily
    const abortA = new AbortController();
    const pA = searchGateway(config, { query: 'AI release 2026' }, abortA.signal, {
      tavilyEndpoint: `${fixture.origin}/tavily/search`,
    });
    const pB = searchGateway(config, { query: 'AI release 2026' }, AbortSignal.timeout(10_000), {
      tavilyEndpoint: `${fixture.origin}/tavily/search`,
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
      { tavilyEndpoint: `${fixture.origin}/tavily/search` },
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
    await fixture.close();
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

  const fixture = await startHttpFixture((req, res) => {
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

  const config: Parameters<typeof searchGateway>[0] = {
    gateway: '',
    model: 'deepseek-chat',
    managedGateway: false,
    maxTurns: 4,
    timeoutMs: 30_000,
    webSearch: {
      provider: 'searxng',
      searxngUrl: `${fixture.origin}/searx`,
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
    await fixture.close();
  }
});
