/**
 * @file 验证内置 Anthropic /v1/messages 回环协议桥、延迟加载工具归一化、Gemini 模型发现与新协议 LlmTransport。
 * @implementation 覆盖流式 SSE 文本/思考/多轮 tool_use、thoughtSignature 缓存、DeferredToolPlaceholder/defer_loading 过滤、tool_reference 展开、/compact 防重锁、实验性 Beta 块容错、DeepSeek 空思考回填及 count_tokens/错误脱敏。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { APICallError, type LanguageModel, type ModelMessage } from 'ai';
import { resolveModelProfile, type ProviderEndpoint } from '../../shared/types.js';
import { sanitizeJsonSchemaForGemini } from '../../server/modules/providers/ai-sdk-transports.js';
import {
  normalizeAnthropicBridgeRequest,
  openAnthropicBridge,
  SKIP_THOUGHT_SIGNATURE_VALIDATOR,
} from '../../server/modules/providers/anthropic-bridge.js';
import { discoverSingleProvider } from '../../server/modules/providers/discovery.js';
import { defaultLlmClient } from '../../server/modules/providers/llm-client.js';
import type { ResolvedModelTarget } from '../../server/modules/providers/resolver.js';

function geminiTarget(
  baseUrl = 'https://generativelanguage.googleapis.com/v1beta',
): ResolvedModelTarget {
  return {
    rawModelId: 'gemini:gemini-2.5-pro',
    upstreamModelId: 'gemini-2.5-pro',
    providerKind: 'provider',
    providerId: 'gemini',
    protocol: 'google-gemini',
    baseUrl,
    authScheme: 'x-api-key',
    token: 'AIzaSyTestSecretKey987654321',
    managedGateway: false,
    profile: resolveModelProfile('gemini-2.5-pro'),
  };
}

function parseSseEvents(raw: string): Array<{ event: string; data: Record<string, unknown> }> {
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
  for (const chunk of raw.split('\n\n')) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    let event = '';
    let dataLine = '';
    for (const line of trimmed.split('\n')) {
      if (line.startsWith('event: ')) event = line.slice(7).trim();
      else if (line.startsWith('data: ')) dataLine = line.slice(6);
    }
    if (event && dataLine) {
      events.push({ event, data: JSON.parse(dataLine) as Record<string, unknown> });
    }
  }
  return events;
}

const dummyModel = { specificationVersion: 'v4' } as unknown as LanguageModel;

test('sanitizeJsonSchemaForGemini strips unsupported fields and preserves valid structure', () => {
  const cleaned = sanitizeJsonSchemaForGemini({
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: 'urn:test',
    $defs: { helper: { type: 'string' } },
    type: 'object',
    additionalProperties: false,
    properties: {
      query: { type: 'string', default: 'abc', examples: ['hello'] },
      mode: { const: 'fast' },
      note: { type: ['string', 'null'], description: 'optional note' },
      nested: {
        type: 'object',
        additionalProperties: false,
        properties: { count: { type: 'integer', exclusiveMinimum: 0 } },
      },
    },
    required: ['query'],
  });
  assert.equal('$schema' in cleaned, false);
  assert.equal('$id' in cleaned, false);
  assert.equal('$defs' in cleaned, false);
  assert.equal('additionalProperties' in cleaned, false);
  assert.deepEqual(cleaned.required, ['query']);
  const props = cleaned.properties as Record<string, Record<string, unknown>>;
  assert.ok(props.query && props.mode && props.note && props.nested);
  assert.equal('default' in props.query, false);
  assert.equal('examples' in props.query, false);
  assert.deepEqual(props.mode.enum, ['fast']);
  assert.equal(props.note.type, 'string');
  assert.equal(props.note.nullable, true);
  assert.equal('additionalProperties' in props.nested, false);
});

test('Anthropic bridge streams interleaved thinking, text, and tool_use, caches thoughtSignature across turns, and falls back on cold resume', async () => {
  const capturedCalls: Array<{
    messages: ModelMessage[];
    tools?: Record<string, unknown>;
    system?: string;
  }> = [];

  const controller = new AbortController();
  const bridge = await openAnthropicBridge(geminiTarget(), controller.signal, {
    modelFactory: () => dummyModel,
    streamTextFn: ((options: Record<string, unknown>) => {
      capturedCalls.push({
        messages: options.messages as ModelMessage[],
        tools: options.tools as Record<string, unknown> | undefined,
        system: options.system as string | undefined,
      });
      const turn = capturedCalls.length;
      async function* stream() {
        if (turn === 1) {
          yield { type: 'reasoning-delta', id: 'r1', text: 'Let me check the file.' };
          yield { type: 'text-delta', id: 't1', text: 'Reading now.' };
          yield {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'read_file',
            input: { path: 'README.md' },
            providerMetadata: { google: { thoughtSignature: 'sig_live_turn_1' } },
          };
          yield {
            type: 'finish',
            finishReason: 'tool-calls',
            rawFinishReason: 'STOP',
            totalUsage: {
              inputTokens: 120,
              outputTokens: 35,
              totalTokens: 155,
              inputTokenDetails: { noCacheTokens: 100, cacheReadTokens: 20, cacheWriteTokens: 0 },
              outputTokenDetails: { textTokens: 20, reasoningTokens: 15 },
            },
          };
        } else {
          yield { type: 'text-delta', id: 't2', text: 'Done reading.' };
          yield {
            type: 'finish',
            finishReason: 'stop',
            rawFinishReason: 'STOP',
            totalUsage: {
              inputTokens: 200,
              outputTokens: 12,
              totalTokens: 212,
              inputTokenDetails: { noCacheTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 },
              outputTokenDetails: { textTokens: 12, reasoningTokens: 0 },
            },
          };
        }
      }
      return { fullStream: stream() } as unknown as ReturnType<typeof import('ai').streamText>;
    }) as typeof import('ai').streamText,
  });

  try {
    // Unauthorized request must fail with 401
    const unauth = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    assert.equal(unauth.status, 401);

    // Turn 1: streaming with Anthropic server tools + cache_control + custom tool
    const res1 = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
        'anthropic-beta': 'prompt-caching-2024-07-31',
      },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: true,
        max_tokens: 1024,
        system: [{ type: 'text', text: 'You are helpful.', cache_control: { type: 'ephemeral' } }],
        tools: [
          { type: 'web_search_20250305', name: 'web_search', max_uses: 1 },
          { type: 'computer_20250124', name: 'computer' },
          {
            name: 'read_file',
            description: 'Read a file',
            input_schema: {
              $schema: 'http://json-schema.org/draft-07/schema#',
              type: 'object',
              additionalProperties: false,
              properties: { path: { type: 'string' } },
              required: ['path'],
            },
            cache_control: { type: 'ephemeral' },
          },
        ],
        messages: [{ role: 'user', content: 'Read README.md' }],
      }),
    });
    assert.equal(res1.status, 200);
    const events1 = parseSseEvents(await res1.text());
    assert.equal(events1[0]?.event, 'message_start');
    assert.ok(
      events1.some(
        (e) =>
          e.event === 'content_block_delta' &&
          (e.data.delta as Record<string, unknown>)?.type === 'thinking_delta',
      ),
    );
    assert.ok(
      events1.some(
        (e) =>
          e.event === 'content_block_delta' &&
          (e.data.delta as Record<string, unknown>)?.type === 'text_delta',
      ),
    );
    assert.ok(
      events1.some(
        (e) =>
          e.event === 'content_block_start' &&
          (e.data.content_block as Record<string, unknown>)?.type === 'tool_use',
      ),
    );
    const msgDelta = events1.find((e) => e.event === 'message_delta');
    assert.equal((msgDelta?.data.delta as Record<string, unknown>)?.stop_reason, 'tool_use');
    assert.equal((msgDelta?.data.usage as Record<string, unknown>)?.cache_read_input_tokens, 20);
    assert.equal(events1.at(-1)?.event, 'message_stop');

    // Anthropic server tools must be filtered out; only read_file remains
    assert.deepEqual(Object.keys(capturedCalls[0]?.tools ?? {}), ['read_file']);
    assert.equal(capturedCalls[0]?.system, 'You are helpful.');

    // Turn 2: replay cached call_1 (live thoughtSignature) + uncached call_cold (cold resume sentinel)
    const res2 = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': bridge.token,
      },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: true,
        messages: [
          { role: 'user', content: 'Read README.md' },
          {
            role: 'assistant',
            content: [
              { type: 'tool_use', id: 'call_1', name: 'read_file', input: { path: 'README.md' } },
              { type: 'tool_use', id: 'call_cold', name: 'read_file', input: { path: 'OLD.md' } },
            ],
          },
          {
            role: 'user',
            content: [
              { type: 'tool_result', tool_use_id: 'call_1', content: 'Hello world' },
              {
                type: 'tool_result',
                tool_use_id: 'call_cold',
                content: 'Not found',
                is_error: true,
              },
              { type: 'text', text: 'Summarize both.' },
            ],
          },
        ],
      }),
    });
    assert.equal(res2.status, 200);
    await res2.text();

    const turn2Messages = capturedCalls[1]?.messages ?? [];
    const assistantMsg = turn2Messages.find((m) => m.role === 'assistant');
    assert.ok(assistantMsg && Array.isArray(assistantMsg.content));
    const toolCalls = assistantMsg.content.filter((p) => p.type === 'tool-call') as Array<{
      toolCallId: string;
      providerOptions?: { google?: { thoughtSignature?: string } };
    }>;
    assert.equal(toolCalls[0]?.toolCallId, 'call_1');
    assert.equal(toolCalls[0]?.providerOptions?.google?.thoughtSignature, 'sig_live_turn_1');
    assert.equal(toolCalls[1]?.toolCallId, 'call_cold');
    assert.equal(
      toolCalls[1]?.providerOptions?.google?.thoughtSignature,
      SKIP_THOUGHT_SIGNATURE_VALIDATOR,
    );

    // User message containing tool_result + text must split into tool message + user message
    const toolMsg = turn2Messages.find((m) => m.role === 'tool');
    assert.ok(toolMsg && Array.isArray(toolMsg.content) && toolMsg.content.length === 2);
    assert.equal((toolMsg.content[1] as { output?: { type?: string } }).output?.type, 'error-text');
  } finally {
    await bridge.close();
  }
});

test('Anthropic bridge supports stream: false, count_tokens, abort propagation, and sanitized errors', async () => {
  let streamAborted = false;
  let streamStartedResolve: (() => void) | undefined;
  const streamStarted = new Promise<void>((resolve) => {
    streamStartedResolve = resolve;
  });

  const controller = new AbortController();
  const bridge = await openAnthropicBridge(geminiTarget(), controller.signal, {
    modelFactory: () => dummyModel,
    generateTextFn: (async () => ({
      content: [
        { type: 'reasoning', text: 'Thinking...' },
        { type: 'text', text: 'Final answer' },
      ],
      text: 'Final answer',
      finishReason: 'stop',
      totalUsage: {
        inputTokens: 50,
        outputTokens: 10,
        totalTokens: 60,
        inputTokenDetails: { noCacheTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokenDetails: { textTokens: 10, reasoningTokens: 0 },
      },
    })) as unknown as typeof import('ai').generateText,
    streamTextFn: ((options: Record<string, unknown>) => {
      const abortSignal = options.abortSignal as AbortSignal;
      const mode = (options.messages as Array<{ content: unknown }>)[0]?.content;
      if (mode === 'trigger-upstream-error') {
        async function* errStream() {
          yield {
            type: 'error',
            error: new APICallError({
              message: 'Invalid API key AIzaSyTestSecretKey987654321',
              url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro',
              requestBodyValues: {},
              statusCode: 401,
              responseBody: 'API key AIzaSyTestSecretKey987654321 is invalid',
            }),
          };
        }
        return { fullStream: errStream() } as unknown as ReturnType<typeof import('ai').streamText>;
      }
      async function* slowStream() {
        streamStartedResolve?.();
        await new Promise<void>((resolve) => {
          if (abortSignal.aborted) {
            streamAborted = true;
            resolve();
            return;
          }
          abortSignal.addEventListener(
            'abort',
            () => {
              streamAborted = true;
              resolve();
            },
            { once: true },
          );
        });
      }
      return { fullStream: slowStream() } as unknown as ReturnType<typeof import('ai').streamText>;
    }) as typeof import('ai').streamText,
  });

  try {
    // 1. Non-streaming response
    const nonStream = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: false,
        messages: [{ role: 'user', content: 'Hello' }],
      }),
    });
    assert.equal(nonStream.status, 200);
    const json = (await nonStream.json()) as {
      type: string;
      stop_reason: string;
      content: Array<{ type: string; text?: string; thinking?: string }>;
    };
    assert.equal(json.type, 'message');
    assert.equal(json.stop_reason, 'end_turn');
    assert.equal(json.content[0]?.type, 'thinking');
    assert.equal(json.content[1]?.text, 'Final answer');

    // 2. count_tokens endpoint
    const countRes = await fetch(`${bridge.origin}/v1/messages/count_tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        messages: [{ role: 'user', content: 'Estimate my tokens please.' }],
      }),
    });
    assert.equal(countRes.status, 200);
    const countJson = (await countRes.json()) as { input_tokens: number };
    assert.ok(countJson.input_tokens > 0);

    // 3. Unsupported content block returns sanitized 400 Anthropic error
    const badBlock = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        messages: [{ role: 'user', content: [{ type: 'unknown_magic_block' }] }],
      }),
    });
    assert.equal(badBlock.status, 400);
    const badJson = (await badBlock.json()) as { type: string; error: { type: string } };
    assert.equal(badJson.type, 'error');
    assert.equal(badJson.error.type, 'invalid_request_error');

    // 4. Upstream 401 error is sanitized and never leaks the upstream API key
    const errRes = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: true,
        messages: [{ role: 'user', content: 'trigger-upstream-error' }],
      }),
    });
    assert.equal(errRes.status, 401);
    const errBody = await errRes.text();
    assert.equal(errBody.includes('AIzaSyTestSecretKey987654321'), false);
    const errParsed = JSON.parse(errBody) as { type: string; error: { type: string } };
    assert.equal(errParsed.type, 'error');
    assert.equal(errParsed.error.type, 'authentication_error');

    // 5. Client abort propagates immediately to streamText abortSignal
    const clientAbort = new AbortController();
    const pendingFetch = fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: true,
        messages: [{ role: 'user', content: 'slow-stream' }],
      }),
      signal: clientAbort.signal,
    }).catch(() => undefined);
    await streamStarted;
    clientAbort.abort();
    await pendingFetch;
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(streamAborted, true);
  } finally {
    await bridge.close();
  }
});

test('discoverSingleProvider discovers paginated Gemini /v1beta/models and filters non-generateContent models', async () => {
  const receivedHeaders: Array<string | undefined> = [];
  const server = createServer((req, res) => {
    receivedHeaders.push(
      typeof req.headers['x-goog-api-key'] === 'string' ? req.headers['x-goog-api-key'] : undefined,
    );
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/v1beta/models' && !url.searchParams.get('pageToken')) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-2.5-pro',
              displayName: 'Gemini 2.5 Pro',
              inputTokenLimit: 1_048_576,
              supportedGenerationMethods: ['generateContent', 'countTokens'],
            },
            {
              name: 'models/text-embedding-004',
              displayName: 'Text Embedding',
              supportedGenerationMethods: ['embedContent'],
            },
          ],
          nextPageToken: 'page-2',
        }),
      );
      return;
    }
    if (url.pathname === '/v1beta/models' && url.searchParams.get('pageToken') === 'page-2') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-2.5-flash',
              displayName: 'Gemini 2.5 Flash',
              inputTokenLimit: 1_048_576,
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const prevKey = process.env.TEST_GEMINI_DISCOVERY_KEY;
  process.env.TEST_GEMINI_DISCOVERY_KEY = 'gemini-discovery-secret';
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const endpoint: ProviderEndpoint = {
      id: 'gemini',
      name: 'Google Gemini',
      enabled: true,
      protocol: 'google-gemini',
      baseUrl: `http://127.0.0.1:${addr.port}/v1beta`,
      authScheme: 'x-api-key',
      apiKeyEnv: 'TEST_GEMINI_DISCOVERY_KEY',
      discovery: 'google-models',
    };
    const result = await discoverSingleProvider(endpoint);
    assert.equal(result.discovery.status, 'ready');
    assert.equal(result.models.length, 2);
    assert.deepEqual(
      result.models.map((m) => m.id),
      ['gemini:gemini-2.5-pro', 'gemini:gemini-2.5-flash'],
    );
    assert.equal(result.models[0]?.capabilities?.contextWindow, 1_048_576);
    assert.equal(receivedHeaders[0], 'gemini-discovery-secret');
  } finally {
    if (prevKey === undefined) delete process.env.TEST_GEMINI_DISCOVERY_KEY;
    else process.env.TEST_GEMINI_DISCOVERY_KEY = prevKey;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('LlmClient dispatches GoogleGeminiTransport and OpenAIResponsesTransport end-to-end', async () => {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const url = req.url ?? '';
    if (url.includes(':generateContent')) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          candidates: [
            {
              content: { role: 'model', parts: [{ text: 'Hello from Gemini' }] },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 4, totalTokenCount: 19 },
        }),
      );
      return;
    }
    if (url.endsWith('/responses')) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          id: 'resp_1',
          object: 'response',
          created_at: 1700000000,
          model: 'gpt-4.1',
          status: 'completed',
          output: [
            {
              id: 'msg_1',
              type: 'message',
              role: 'assistant',
              status: 'completed',
              content: [
                { type: 'output_text', text: 'Hello from OpenAI Responses', annotations: [] },
              ],
            },
          ],
          usage: { input_tokens: 20, output_tokens: 6, total_tokens: 26 },
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');

    const geminiRes = await defaultLlmClient.send({
      target: geminiTarget(`http://127.0.0.1:${addr.port}/v1beta`),
      taskKind: 'utility',
      maxTokens: 256,
      messages: [{ role: 'user', content: 'Say hi' }],
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(geminiRes.text, 'Hello from Gemini');
    assert.equal(geminiRes.stopReason, 'end_turn');

    const openaiRes = await defaultLlmClient.send({
      target: {
        rawModelId: 'openai:gpt-4.1',
        upstreamModelId: 'gpt-4.1',
        providerKind: 'provider',
        providerId: 'openai',
        protocol: 'openai-responses',
        baseUrl: `http://127.0.0.1:${addr.port}/v1`,
        authScheme: 'bearer',
        token: 'sk-test-openai',
        managedGateway: false,
        profile: resolveModelProfile('gpt-4.1'),
      },
      taskKind: 'utility',
      maxTokens: 256,
      messages: [{ role: 'user', content: 'Say hi' }],
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(openaiRes.text, 'Hello from OpenAI Responses');
    assert.equal(openaiRes.stopReason, 'end_turn');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Anthropic bridge folds inline role=system messages from Claude Agent SDK into top-level system prompt', async () => {
  let capturedSystem: string | undefined;
  let capturedRoles: string[] = [];
  const target: ResolvedModelTarget = {
    rawModelId: 'google:gemini-2.5-flash',
    upstreamModelId: 'gemini-2.5-flash',
    providerKind: 'provider',
    providerId: 'google',
    protocol: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authScheme: 'x-api-key',
    token: 'AIza-system-role-test',
    managedGateway: false,
    profile: resolveModelProfile('gemini-2.5-flash'),
  };

  const bridge = await openAnthropicBridge(target, AbortSignal.timeout(10_000), {
    modelFactory: () => ({}) as never,
    generateTextFn: (async (params: Record<string, unknown>) => {
      capturedSystem = typeof params.system === 'string' ? params.system : undefined;
      capturedRoles = Array.isArray(params.messages)
        ? (params.messages as Array<{ role?: string }>).map((m) => m.role ?? '')
        : [];
      return {
        content: [{ type: 'text', text: 'ok' }],
        text: 'ok',
        reasoning: [],
        toolCalls: [],
        finishReason: 'stop',
        usage: { inputTokens: 10, outputTokens: 2 },
      };
    }) as never,
  });

  try {
    const res = await fetch(`${bridge.origin}/v1/messages?beta=true`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({
        model: 'google:gemini-2.5-flash',
        max_tokens: 128,
        stream: false,
        system: [{ type: 'text', text: 'Top-level system instruction' }],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Hello Gemini' }] },
          { role: 'system', content: [{ type: 'text', text: 'Inline SDK system reminder' }] },
        ],
      }),
    });
    assert.equal(res.status, 200);
    assert.equal(capturedSystem, 'Top-level system instruction\n\nInline SDK system reminder');
    assert.deepEqual(capturedRoles, ['user']);
  } finally {
    await bridge.close();
  }
});

test('Anthropic bridge filters deferred tools, expands tool_reference, preserves unlocked tools after /compact, tolerates experimental beta blocks, and backfills DeepSeek empty reasoning', async () => {
  const capturedCalls: Array<{
    tools?: Record<string, unknown>;
    toolChoice?: unknown;
    messages: ModelMessage[];
  }> = [];

  const bridge = await openAnthropicBridge(geminiTarget(), AbortSignal.timeout(10_000), {
    modelFactory: () => dummyModel,
    generateTextFn: (async (params: Record<string, unknown>) => {
      capturedCalls.push({
        tools: params.tools as Record<string, unknown> | undefined,
        toolChoice: params.toolChoice,
        messages: params.messages as ModelMessage[],
      });
      return {
        content: [{ type: 'text', text: 'ok' }],
        text: 'ok',
        finishReason: 'stop',
        usage: { inputTokens: 20, outputTokens: 4 },
      };
    }) as unknown as typeof import('ai').generateText,
  });

  try {
    const heavySchema = {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Plane project UUID'.repeat(20) },
      },
      required: ['projectId'],
    };

    // 1. Legacy full-list mode: unsearched defer_loading tools are omitted, count_tokens reflects filtering, and forced tool_choice on locked tool falls back to auto
    const eagerCountRes = await fetch(`${bridge.origin}/v1/messages/count_tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        tools: [
          { name: 'ToolSearch', input_schema: { type: 'object', properties: {} } },
          {
            name: 'mcp__atelier__external_0_0_plane_list',
            description: 'plane/list_projects — List Plane projects',
            input_schema: heavySchema,
          },
        ],
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    const deferredCountRes = await fetch(`${bridge.origin}/v1/messages/count_tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        tools: [
          { name: 'ToolSearch', input_schema: { type: 'object', properties: {} } },
          {
            name: 'mcp__atelier__external_0_0_plane_list',
            description: 'plane/list_projects — List Plane projects',
            input_schema: heavySchema,
            defer_loading: true,
          },
        ],
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    const eagerTokens = ((await eagerCountRes.json()) as { input_tokens: number }).input_tokens;
    const deferredTokens = ((await deferredCountRes.json()) as { input_tokens: number })
      .input_tokens;
    assert.ok(
      deferredTokens < eagerTokens,
      `expected deferred count_tokens (${deferredTokens}) < eager (${eagerTokens})`,
    );

    const turn1Res = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: false,
        tool_choice: { type: 'tool', name: 'mcp__atelier__external_0_0_plane_list' },
        tools: [
          { name: 'ToolSearch', input_schema: { type: 'object', properties: {} } },
          {
            name: 'mcp__atelier__external_0_0_plane_list',
            description: 'plane/list_projects — List Plane projects',
            input_schema: heavySchema,
            defer_loading: true,
          },
        ],
        messages: [{ role: 'user', content: 'List Plane projects' }],
      }),
    });
    assert.equal(turn1Res.status, 200);
    assert.deepEqual(Object.keys(capturedCalls[0]?.tools ?? {}), ['ToolSearch']);
    assert.equal(capturedCalls[0]?.toolChoice, 'auto');

    // 2. SDK 0.3.358 mode: DeferredToolPlaceholder is stripped, tool_reference expands to rich <function> text, and unlocked tool enters ToolSet
    const turn2Res = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: false,
        tools: [
          { name: 'Read', input_schema: { type: 'object', properties: {} } },
          { name: 'ToolSearch', input_schema: { type: 'object', properties: {} } },
          {
            name: 'DeferredToolPlaceholder',
            description: 'Reserved placeholder',
            input_schema: { type: 'object', properties: {} },
            defer_loading: true,
          },
          {
            name: 'mcp__atelier__external_0_0_plane_list',
            description: 'plane/list_projects — List Plane projects',
            input_schema: heavySchema,
            defer_loading: true,
          },
        ],
        messages: [
          { role: 'user', content: 'List Plane projects' },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_ts_1',
                name: 'ToolSearch',
                input: { query: 'plane' },
              },
            ],
          },
          {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'toolu_ts_1',
                content: [
                  {
                    type: 'tool_reference',
                    tool_name: 'mcp__atelier__external_0_0_plane_list',
                  },
                ],
              },
            ],
          },
        ],
      }),
    });
    assert.equal(turn2Res.status, 200);
    assert.deepEqual(Object.keys(capturedCalls[1]?.tools ?? {}), [
      'Read',
      'ToolSearch',
      'mcp__atelier__external_0_0_plane_list',
    ]);
    const toolMsg = capturedCalls[1]?.messages.find((m) => m.role === 'tool');
    assert.ok(toolMsg && Array.isArray(toolMsg.content));
    const toolOutput = (toolMsg.content[0] as { output?: { type?: string; value?: string } })
      ?.output;
    assert.equal(toolOutput?.type, 'text');
    assert.match(toolOutput?.value ?? '', /mcp__atelier__external_0_0_plane_list/u);
    assert.match(toolOutput?.value ?? '', /plane\/list_projects/u);
    assert.match(toolOutput?.value ?? '', /projectId/u);

    // 3. Post-/compact turn + experimental beta content blocks: unlocked tool stays available without tool_reference in messages and beta blocks do not trigger 400
    const postCompactRes = await fetch(`${bridge.origin}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        model: 'gemini:gemini-2.5-pro',
        stream: false,
        context_management: { edits: [{ type: 'clear_thinking_20251015', keep: 'all' }] },
        tools: [
          { name: 'Read', input_schema: { type: 'object', properties: {} } },
          { name: 'ToolSearch', input_schema: { type: 'object', properties: {} } },
          {
            name: 'DeferredToolPlaceholder',
            input_schema: { type: 'object', properties: {} },
            defer_loading: true,
          },
          {
            name: 'mcp__atelier__external_0_0_plane_list',
            description: 'plane/list_projects — List Plane projects',
            input_schema: heavySchema,
            defer_loading: true,
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Compacted summary' },
              { type: 'tool_addition', tools: ['mcp__atelier__external_0_0_plane_list'] },
              { type: 'tool_removal', tools: [] },
              { type: 'mid_conv_system', text: 'Mid-conversation reminder' },
              { type: 'connector_text', text: 'Connector context' },
              { type: 'compaction', summary: 'Compacted' },
            ],
          },
          {
            role: 'assistant',
            content: [
              { type: 'mcp_tool_use', id: 'mcpt_1', name: 'noop' },
              { type: 'tool_search_tool_result', content: [] },
              { type: 'compaction', summary: 'Assistant compaction metadata' },
              { type: 'text', text: 'Ready to continue.' },
            ],
          },
          { role: 'user', content: 'Now call the unlocked Plane tool.' },
        ],
      }),
    });
    assert.equal(postCompactRes.status, 200);
    assert.deepEqual(Object.keys(capturedCalls[2]?.tools ?? {}), [
      'Read',
      'ToolSearch',
      'mcp__atelier__external_0_0_plane_list',
    ]);
  } finally {
    await bridge.close();
  }

  // 4. DeepSeek thinking mode backfills empty reasoning part on assistant tool-call turns after last user message
  const deepseekTarget: ResolvedModelTarget = {
    rawModelId: 'ds:deepseek-reasoner',
    upstreamModelId: 'deepseek-reasoner',
    providerKind: 'provider',
    providerId: 'ds',
    protocol: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    authScheme: 'bearer',
    token: 'sk-deepseek-test',
    managedGateway: false,
    profile: resolveModelProfile('deepseek-reasoner'),
  };
  const dsNormalized = normalizeAnthropicBridgeRequest(
    {
      model: 'ds:deepseek-reasoner',
      stream: true,
      tools: [{ name: 'ToolSearch', input_schema: { type: 'object', properties: {} } }],
      messages: [
        { role: 'user', content: 'Search Plane tools' },
        {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'call_ds_1', name: 'ToolSearch', input: { query: 'plane' } },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'call_ds_1', content: 'Loaded' }],
        },
      ],
    },
    deepseekTarget,
  );
  const dsAssistant = dsNormalized.messages.find((m) => m.role === 'assistant');
  assert.ok(dsAssistant && Array.isArray(dsAssistant.content));
  assert.equal(dsAssistant.content[0]?.type, 'reasoning');
});
