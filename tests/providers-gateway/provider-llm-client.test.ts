/**
 * @file 验证自维护模型画像、统一模型目标解析器、LlmClient 协议适配及运行环境派生。
 * @implementation 使用本地回环 HTTP 替身覆盖默认思考模型、tool_choice 兼容、thinking 块容忍、结构化错误体、截断检查、SSE 流式聚合与大窗口压缩阈值。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  autoCompactWindowForProfile,
  resolveModelProfile,
  type AppConfig,
} from '../../shared/types.js';
import { clearGatewaySearchCaches, searchGateway } from '../../server/modules/gateway/search.js';
import {
  resolveCommitSuggestionBudget,
  suggestCommitMessage,
} from '../../server/modules/git/commit-suggestion.js';
import {
  buildAnthropicMessagesBody,
  defaultLlmClient,
  LlmError,
} from '../../server/modules/providers/llm-client.js';
import {
  resolveMessagesEndpoint,
  resolveModelTarget,
} from '../../server/modules/providers/resolver.js';
import { RunEnvironment } from '../../server/modules/runs/run-environment.js';

test('resolveModelProfile owns multi-vendor compatibility traits without hardcoding contextWindow', () => {
  const flash = resolveModelProfile('magpie:deepseek-flash');
  assert.equal(flash.vendor, 'deepseek');
  assert.equal(flash.contextWindow, undefined);
  assert.equal(flash.imageInput, true);
  assert.equal(flash.thinkingDefault, 'enabled');
  assert.equal(flash.toolChoiceInThinking, 'auto-only');
  assert.deepEqual(flash.supportedEfforts, ['off', 'low', 'high', 'max']);
  assert.equal(autoCompactWindowForProfile(flash), 200_000);

  const pro = resolveModelProfile('deepseek-v4-pro');
  assert.equal(pro.vendor, 'deepseek');
  assert.equal(pro.imageInput, false);
  assert.equal(pro.contextWindow, undefined);
  assert.equal(autoCompactWindowForProfile(pro), 200_000);

  const claudeDefault = resolveModelProfile('claude-sonnet-4-5');
  assert.equal(claudeDefault.vendor, 'anthropic');
  assert.equal(claudeDefault.contextWindow, undefined);
  assert.equal(autoCompactWindowForProfile(claudeDefault), 200_000);

  const claude1m = resolveModelProfile('claude-sonnet-4-5[1m]');
  assert.equal(claude1m.vendor, 'anthropic');
  assert.equal(claude1m.contextWindow, 1_000_000);
  assert.equal(autoCompactWindowForProfile(claude1m), 786_432);

  const overridden = resolveModelProfile('deepseek-v4-pro', {
    imageInput: true,
    thinkingDefault: 'disabled',
    contextWindow: 1_000_000,
  });
  assert.equal(overridden.imageInput, true);
  assert.equal(overridden.thinkingDefault, 'disabled');
  assert.equal(overridden.contextWindow, 1_000_000);
  assert.equal(autoCompactWindowForProfile(overridden), 786_432);

  const unknown = resolveModelProfile('custom-local-llm');
  assert.equal(unknown.vendor, 'unknown');
  assert.equal(unknown.contextWindow, undefined);
  assert.equal(autoCompactWindowForProfile(unknown), 200_000);

  const arkAuto = resolveModelProfile('ark-code-latest');
  assert.equal(arkAuto.vendor, 'volcengine');
  assert.equal(arkAuto.toolCalling, true);
  assert.equal(arkAuto.contextWindow, undefined);
  assert.equal(autoCompactWindowForProfile(arkAuto), 200_000);

  const doubao = resolveModelProfile('doubao-seed-2.1-pro');
  assert.equal(doubao.vendor, 'volcengine');
  assert.equal(doubao.imageInput, true);
  assert.deepEqual(doubao.inputModalities, { image: true, video: true });
  assert.equal(doubao.contextWindow, undefined);
  assert.equal(doubao.maxOutputTokens, 256_000);

  const flash41Long = resolveModelProfile('deepseek-v4.1-flash[1m]');
  assert.equal(flash41Long.vendor, 'deepseek');
  assert.equal(flash41Long.contextWindow, 1_000_000);
  assert.equal(autoCompactWindowForProfile(flash41Long), 786_432);
});

test('resolveModelTarget and resolveMessagesEndpoint normalize routing without duplicating /v1', () => {
  assert.equal(
    resolveMessagesEndpoint('http://127.0.0.1:3001/v1/')?.href,
    'http://127.0.0.1:3001/v1/messages',
  );
  assert.equal(
    resolveMessagesEndpoint('https://ark.cn-beijing.volces.com/api/plan')?.href,
    'https://ark.cn-beijing.volces.com/api/plan/v1/messages',
  );
  assert.equal(
    resolveMessagesEndpoint('https://api.deepseek.com/anthropic')?.href,
    'https://api.deepseek.com/anthropic/v1/messages',
  );
  assert.equal(resolveMessagesEndpoint('http://user:pass@127.0.0.1:3001'), undefined);

  const target = resolveModelTarget(
    {
      gateway: 'http://127.0.0.1:3001',
      managedGateway: true,
      model: 'magpie:deepseek-flash',
    },
    { magpieOrigin: 'http://127.0.0.1:3425' },
  );
  assert.equal(target.providerKind, 'magpie');
  assert.equal(target.upstreamModelId, 'deepseek-flash');
  assert.equal(target.baseUrl, 'http://127.0.0.1:3425');
  assert.equal(target.managedGateway, false);
  assert.equal(target.profile.vendor, 'deepseek');
});

test('buildAnthropicMessagesBody adapts thinking mode and strips conflicting tool_choice', () => {
  const deepseekTarget = resolveModelTarget({
    gateway: 'http://127.0.0.1:3001',
    model: 'deepseek-flash',
  });
  const utilityBody = buildAnthropicMessagesBody({
    target: deepseekTarget,
    taskKind: 'utility',
    maxTokens: 1200,
    messages: [{ role: 'user', content: 'hi' }],
    signal: new AbortController().signal,
  });
  assert.deepEqual(utilityBody.thinking, { type: 'disabled' });

  const reasoningBody = buildAnthropicMessagesBody({
    target: deepseekTarget,
    taskKind: 'reasoning',
    maxTokens: 16_000,
    effort: 'high',
    messages: [{ role: 'user', content: 'plan' }],
    tools: [{ name: 'inspect', input_schema: { type: 'object' } }],
    toolChoice: { type: 'tool', name: 'inspect' },
    signal: new AbortController().signal,
  });
  assert.equal('thinking' in reasoningBody, false);
  assert.deepEqual(reasoningBody.output_config, { effort: 'high' });
  assert.equal('tool_choice' in reasoningBody, false);

  const claudeTarget = resolveModelTarget({
    gateway: 'http://127.0.0.1:3001',
    model: 'claude-sonnet-4-5',
  });
  const claudeUtility = buildAnthropicMessagesBody({
    target: claudeTarget,
    taskKind: 'utility',
    maxTokens: 1200,
    messages: [{ role: 'user', content: 'hi' }],
    toolChoice: { type: 'tool', name: 'inspect' },
    signal: new AbortController().signal,
  });
  assert.equal('thinking' in claudeUtility, false);
  assert.deepEqual(claudeUtility.tool_choice, { type: 'tool', name: 'inspect' });
});

test('AnthropicMessagesTransport parses thinking blocks and structured 4xx error bodies', async (t) => {
  let mode: 'thinking' | 'error-422' | 'error-429' = 'thinking';
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) {
      /* drain */
    }
    if (mode === 'thinking') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [
            { type: 'thinking', thinking: 'internal chain of thought' },
            { type: 'redacted_thinking', data: 'opaque' },
            { type: 'text', text: 'final answer' },
          ],
          usage: {
            input_tokens: 100,
            output_tokens: 40,
            cache_read_input_tokens: 50,
            cache_creation_input_tokens: 0,
          },
        }),
      );
      return;
    }
    const status = mode === 'error-422' ? 422 : 429;
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        error: {
          type: status === 422 ? 'invalid_request_error' : 'rate_limit_error',
          message:
            status === 422
              ? 'tools[0].type=custom is not supported'
              : 'rate limit exceeded for sk-1234567890abcdef1234567890',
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
    gateway: `http://127.0.0.1:${port}`,
    model: 'deepseek-flash',
  });

  const ok = await defaultLlmClient.send({
    target,
    taskKind: 'utility',
    maxTokens: 256,
    messages: [{ role: 'user', content: 'hello' }],
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(ok.stopReason, 'end_turn');
  assert.equal(ok.text, 'final answer');
  assert.equal(ok.usage?.cacheReadTokens, 50);

  mode = 'error-422';
  await assert.rejects(
    () =>
      defaultLlmClient.send({
        target,
        taskKind: 'utility',
        maxTokens: 256,
        messages: [{ role: 'user', content: 'hello' }],
        signal: AbortSignal.timeout(5000),
      }),
    (error: unknown) =>
      error instanceof LlmError &&
      error.kind === 'http' &&
      error.details.httpStatus === 422 &&
      error.details.upstreamType === 'invalid_request_error' &&
      Boolean(error.details.upstreamMessage?.includes('custom is not supported')),
  );

  mode = 'error-429';
  await assert.rejects(
    () =>
      defaultLlmClient.send({
        target,
        taskKind: 'utility',
        maxTokens: 256,
        messages: [{ role: 'user', content: 'hello' }],
        signal: AbortSignal.timeout(5000),
      }),
    (error: unknown) =>
      error instanceof LlmError &&
      error.kind === 'http' &&
      error.details.httpStatus === 429 &&
      !error.details.upstreamMessage?.includes('sk-1234567890abcdef1234567890'),
  );
});

test('AnthropicMessagesTransport aggregates SSE streams, reports activity, and falls back to JSON', async (t) => {
  let mode: 'sse' | 'sse-error' | 'json-fallback' = 'sse';
  const writeSse = (res: import('node:http').ServerResponse, event: unknown) => {
    const typed = event as { type: string };
    res.write(`event: ${typed.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { stream?: boolean };
    if (mode === 'json-fallback' || !body.stream) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: 'json reply' }],
        }),
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    writeSse(res, {
      type: 'message_start',
      message: {
        usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 50 },
      },
    });
    if (mode === 'sse-error') {
      writeSse(res, {
        type: 'error',
        error: { type: 'overloaded_error', message: 'Upstream overloaded' },
      });
      res.end();
      return;
    }
    writeSse(res, { type: 'ping' });
    writeSse(res, {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'thinking', thinking: '' },
    });
    writeSse(res, {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'thinking_delta', thinking: 'chain of thought' },
    });
    writeSse(res, { type: 'content_block_stop', index: 0 });
    writeSse(res, {
      type: 'content_block_start',
      index: 1,
      content_block: { type: 'text', text: '' },
    });
    writeSse(res, {
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'text_delta', text: 'final ' },
    });
    writeSse(res, {
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'text_delta', text: 'answer' },
    });
    writeSse(res, { type: 'content_block_stop', index: 1 });
    writeSse(res, {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 40 },
    });
    writeSse(res, { type: 'message_stop' });
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const port = (server.address() as AddressInfo).port;
  const target = resolveModelTarget({
    gateway: `http://127.0.0.1:${port}`,
    model: 'ark-code-latest',
  });

  const body = buildAnthropicMessagesBody({
    target,
    taskKind: 'utility',
    maxTokens: 512,
    messages: [{ role: 'user', content: 'hello' }],
    stream: true,
    signal: new AbortController().signal,
  });
  assert.equal(body.stream, true);

  let activity = 0;
  const ok = await defaultLlmClient.send({
    target,
    taskKind: 'utility',
    maxTokens: 512,
    messages: [{ role: 'user', content: 'hello' }],
    stream: true,
    onActivity: () => {
      activity += 1;
    },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(ok.stopReason, 'end_turn');
  assert.deepEqual(
    ok.content.map((block) => block.type),
    ['thinking', 'text'],
  );
  assert.equal(ok.text, 'final answer');
  assert.equal(ok.usage?.inputTokens, 100);
  assert.equal(ok.usage?.outputTokens, 40);
  assert.equal(ok.usage?.cacheReadTokens, 50);
  assert.ok(activity > 0);

  mode = 'sse-error';
  await assert.rejects(
    () =>
      defaultLlmClient.send({
        target,
        taskKind: 'utility',
        maxTokens: 512,
        messages: [{ role: 'user', content: 'hello' }],
        stream: true,
        signal: AbortSignal.timeout(5000),
      }),
    (error: unknown) =>
      error instanceof LlmError &&
      error.kind === 'http' &&
      error.details.upstreamType === 'overloaded_error',
  );

  mode = 'json-fallback';
  const fallback = await defaultLlmClient.send({
    target,
    taskKind: 'utility',
    maxTokens: 512,
    messages: [{ role: 'user', content: 'hello' }],
    stream: true,
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(fallback.text, 'json reply');
});

test('AnthropicMessagesTransport handles SSE event-header ping/error without data.type and CRLF frames', async (t) => {
  let mode: 'crlf-ping' | 'header-error' = 'crlf-ping';
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) {
      /* drain */
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (mode === 'header-error') {
      res.write(
        'event: error\r\ndata: {"error":{"type":"invalid_request_error","message":"bad effort"}}\r\n\r\n',
      );
      res.end();
      return;
    }
    res.write('event: ping\r\ndata: {}\r\n\r\n');
    res.write('event: message_start\r\ndata: {"message":{"usage":{"input_tokens":12}}}\r\n\r\n');
    res.write(
      'event: content_block_start\r\ndata: {"index":0,"content_block":{"type":"text","text":""}}\r\n\r\n',
    );
    res.write(
      'event: content_block_delta\r\ndata: {"index":0,"delta":{"type":"text_delta","text":"feat: ok"}}\r\n\r\n',
    );
    res.write('event: content_block_stop\r\ndata: {"index":0}\r\n\r\n');
    res.write(
      'event: message_delta\r\ndata: {"delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}\r\n\r\n',
    );
    res.write('event: message_stop\r\ndata: {}\r\n\r\n');
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const port = (server.address() as AddressInfo).port;
  const target = resolveModelTarget({
    gateway: `http://127.0.0.1:${port}`,
    model: 'gpt-6.1-terra',
  });

  const ok = await defaultLlmClient.send({
    target,
    taskKind: 'utility',
    maxTokens: 4096,
    effort: 'low',
    messages: [{ role: 'user', content: 'diff' }],
    stream: true,
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(ok.stopReason, 'end_turn');
  assert.equal(ok.text, 'feat: ok');

  mode = 'header-error';
  await assert.rejects(
    () =>
      defaultLlmClient.send({
        target,
        taskKind: 'utility',
        maxTokens: 4096,
        messages: [{ role: 'user', content: 'diff' }],
        stream: true,
        signal: AbortSignal.timeout(5000),
      }),
    (error: unknown) =>
      error instanceof LlmError &&
      error.kind === 'http' &&
      error.details.upstreamType === 'invalid_request_error' &&
      Boolean(error.details.upstreamMessage?.includes('bad effort')),
  );
});

test('searchGateway disables thinking for default-thinking models, tolerates thinking blocks, and surfaces 400 reason', async (t) => {
  const seenBodies: Record<string, unknown>[] = [];
  let fail400 = false;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    seenBodies.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
    if (fail400) {
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          error: { type: 'invalid_request_error', message: 'tool_choice unsupported' },
        }),
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        stop_reason: 'end_turn',
        content: [
          { type: 'thinking', thinking: 'searching domain' },
          { type: 'server_tool_use', name: 'web_search' },
          { type: 'web_search_tool_result', content: [] },
          {
            type: 'text',
            text: 'ok',
            citations: [{ url: 'https://docs.deepseek.com/a', title: 'DeepSeek Docs' }],
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const port = (server.address() as AddressInfo).port;
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${port}`,
    model: 'deepseek-flash',
    maxTurns: 1,
    timeoutMs: 30_000,
  };

  const result = await searchGateway(
    config,
    { query: 'anthropic api', domain: 'deepseek.com' },
    AbortSignal.timeout(5000),
  );
  assert.deepEqual(result.sources, [
    { url: 'https://docs.deepseek.com/a', title: 'DeepSeek Docs' },
  ]);
  assert.deepEqual(seenBodies[0]?.thinking, { type: 'disabled' });
  assert.equal('tool_choice' in (seenBodies[0] ?? {}), false);

  fail400 = true;
  clearGatewaySearchCaches();
  await assert.rejects(
    () =>
      searchGateway(
        config,
        { query: 'anthropic api', domain: 'deepseek.com' },
        AbortSignal.timeout(5000),
      ),
    /HTTP 400.*tool_choice unsupported/u,
  );
});

test('suggestCommitMessage disables thinking for deepseek-flash and drops truncated max_tokens replies', async (t) => {
  const seenBodies: Record<string, unknown>[] = [];
  let stopReason = 'end_turn';
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    seenBodies.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        stop_reason: stopReason,
        content: [
          { type: 'thinking', thinking: 'reviewing diff' },
          { type: 'text', text: 'feat: add model profiles\n\nCentralize capabilities.' },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const port = (server.address() as AddressInfo).port;
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${port}`,
    model: 'deepseek-flash',
    maxTurns: 1,
    timeoutMs: 30_000,
  };
  const draft = {
    version: '1',
    branch: 'main',
    suggestion: null,
    fileCount: 1,
    added: 10,
    removed: 2,
    partial: false,
    files: [{ path: 'shared/model-profiles.ts', added: 10, removed: 2 }],
  };

  const message = await suggestCommitMessage(
    config,
    'en',
    draft,
    '+export const x = 1;',
    AbortSignal.timeout(5000),
  );
  assert.deepEqual(seenBodies[0]?.thinking, { type: 'disabled' });
  assert.deepEqual(message, {
    title: 'feat: add model profiles',
    body: 'Centralize capabilities.',
  });

  stopReason = 'max_tokens';
  const truncated = await suggestCommitMessage(
    config,
    'en',
    draft,
    '+export const x = 1;',
    AbortSignal.timeout(5000),
  );
  assert.equal(truncated, null);
});

test('suggestCommitMessage adapts budgets and effort for always-on reasoning and non-reasoning models without tools', async (t) => {
  const seenBodies: Record<string, unknown>[] = [];
  let replyText =
    '```text\nfeat(git): 适配推理模型提交生成\n\n- 按模型画像自动分配预算与 low 推理档位\n```';
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    seenBodies.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        stop_reason: 'end_turn',
        content: [
          { type: 'thinking', thinking: 'analyzing staged diff' },
          { type: 'text', text: replyText },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const port = (server.address() as AddressInfo).port;
  const draft = {
    version: '1',
    branch: 'main',
    suggestion: null,
    fileCount: 2,
    added: 300,
    removed: 0,
    partial: false,
    files: [
      { path: 'docs/decisions/test.md', added: 60, removed: 0 },
      { path: 'server/modules/providers/bridge/deferred-tools.ts', added: 240, removed: 0 },
    ],
  };

  // 1. Always-on reasoning model (gpt-6.1-terra): 4096 max_tokens + effort: low + no tools + unwraps fenced text
  const gpt61 = await suggestCommitMessage(
    {
      gateway: `http://127.0.0.1:${port}`,
      managedGateway: true,
      model: 'gpt-6.1-terra',
      maxTurns: 1,
      timeoutMs: 30_000,
    },
    'zh-CN',
    draft,
    '+export const deferred = true;',
    AbortSignal.timeout(5000),
  );
  assert.equal(seenBodies[0]?.max_tokens, 4096);
  assert.deepEqual(seenBodies[0]?.output_config, { effort: 'low' });
  assert.equal('thinking' in (seenBodies[0] ?? {}), false);
  assert.equal('tools' in (seenBodies[0] ?? {}), false);
  assert.deepEqual(gpt61, {
    title: 'feat(git): 适配推理模型提交生成',
    body: '- 按模型画像自动分配预算与 low 推理档位',
  });

  // 2. Non-reasoning model (gpt-4o): compact 900 max_tokens + no effort/thinking/tools
  replyText = 'fix(git): handle plain model response';
  const gpt4o = await suggestCommitMessage(
    {
      gateway: `http://127.0.0.1:${port}`,
      model: 'gpt-4o',
      maxTurns: 1,
      timeoutMs: 30_000,
    },
    'en',
    draft,
    '+const ok = true;',
    AbortSignal.timeout(5000),
  );
  assert.equal(seenBodies[1]?.max_tokens, 900);
  assert.equal('output_config' in (seenBodies[1] ?? {}), false);
  assert.equal('thinking' in (seenBodies[1] ?? {}), false);
  assert.equal('tools' in (seenBodies[1] ?? {}), false);
  assert.deepEqual(gpt4o, {
    title: 'fix(git): handle plain model response',
    body: '',
  });

  // 3. Budget matrix check for Gemini 3 (always-on reasoning) vs DeepSeek (toggleable)
  const gemini3Budget = resolveCommitSuggestionBudget(
    resolveModelTarget({ gateway: 'http://127.0.0.1:3001', model: 'gemini-3-pro' }),
  );
  assert.equal(gemini3Budget.maxTokens, 4096);
  assert.equal(gemini3Budget.effort, 'low');

  const deepseekBudget = resolveCommitSuggestionBudget(
    resolveModelTarget({ gateway: 'http://127.0.0.1:3001', model: 'deepseek-flash' }),
  );
  assert.equal(deepseekBudget.maxTokens, 2048);
  assert.equal(deepseekBudget.effort, undefined);
});

test('RunEnvironment derives CLAUDE_CODE_AUTO_COMPACT_WINDOW from resolvedContext and suffixes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-run-env-profile-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const envLarge = new RunEnvironment({ native: false, sdkDirectory: dir, event: () => {} });
  const preparedLarge = await envLarge.prepare({
    config: {
      gateway: 'http://127.0.0.1:3001',
      model: 'deepseek-flash',
      maxTurns: 4,
      timeoutMs: 30_000,
    },
    modelId: 'deepseek-flash',
    resolvedContext: {
      contextWindow: 1_048_576,
      autoCompactWindow: 786_432,
      source: 'models-dev',
    },
    signal: AbortSignal.timeout(5000),
    skills: [],
    automaticSkills: [],
  });
  t.after(() => envLarge.dispose(async () => undefined));
  assert.equal(preparedLarge.env.CLAUDE_CODE_SUBAGENT_MODEL, 'deepseek-flash');
  assert.equal(preparedLarge.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '786432');

  const envDefault = new RunEnvironment({ native: false, sdkDirectory: dir, event: () => {} });
  const preparedDefault = await envDefault.prepare({
    config: {
      gateway: 'http://127.0.0.1:3001',
      model: 'claude-sonnet-4-5',
      maxTurns: 4,
      timeoutMs: 30_000,
    },
    modelId: 'claude-sonnet-4-5',
    signal: AbortSignal.timeout(5000),
    skills: [],
    automaticSkills: [],
  });
  t.after(() => envDefault.dispose(async () => undefined));
  assert.equal(preparedDefault.env.CLAUDE_CODE_SUBAGENT_MODEL, 'claude-sonnet-4-5');
  assert.equal(preparedDefault.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '200000');
});
