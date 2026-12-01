/**
 * @file 验证多后端站点搜索（Anthropic / Google Gemini / OpenAI Responses / DeepSeek 自动借道）及来源域名过滤。
 * @implementation 以本地合成响应覆盖域名授权、实际出处、自动借道搜索后端和服务不可用的场景。
 * @updated 2026-12-01T03:50:00-06:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import type { AppConfig } from '../shared/types.js';
import { searchGateway } from '../server/gateway-search.js';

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

    // Direct OpenAI Responses search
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

    // DeepSeek active model automatically borrows enabled OpenAI Responses provider for search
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
    const borrowedRes = await searchGateway(
      deepSeekConfig,
      searchRequest,
      AbortSignal.timeout(10_000),
    );
    assert.deepEqual(borrowedRes.sources, [
      { url: 'https://www.baidu.com/s?wd=news', title: 'Baidu Search' },
    ]);
    assert.equal(openAiHits.length, 2);

    // DeepSeek with no other hosted-search provider returns clear unavailable error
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
