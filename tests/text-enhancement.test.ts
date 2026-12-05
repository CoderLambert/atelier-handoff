/**
 * @file 验证提示词增强 HTTP 路由及其模型和持久化边界。
 * @implementation 用真实运行时、临时数据库和可控回环网关覆盖 SSE 聚合、空闲超时、JSON 回退、限时和断开。
 * @updated 2026-12-05T23:05:00+08:00
 */
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { createApp } from '../server/app.js';
import { enhancementLimits } from '../server/modules/text-enhancement/service.js';

type UpstreamMode = 'reply' | 'hang' | 'stall' | 'stream-error' | 'slow-active';

const writeSse = (res: ServerResponse, event: { type: string } & Record<string, unknown>) => {
  res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
};

const sseText = (res: ServerResponse, text: string) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  writeSse(res, {
    type: 'message_start',
    message: { usage: { input_tokens: 12, output_tokens: 1, cache_read_input_tokens: 3 } },
  });
  writeSse(res, {
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'text', text: '' },
  });
  writeSse(res, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
  writeSse(res, { type: 'content_block_stop', index: 0 });
  writeSse(res, {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { output_tokens: 9 },
  });
  writeSse(res, { type: 'message_stop' });
  res.end();
};

const sseMixedBlocks = (res: ServerResponse) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  writeSse(res, {
    type: 'message_start',
    message: { usage: { input_tokens: 12, output_tokens: 1 } },
  });
  writeSse(res, {
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'thinking', thinking: '' },
  });
  writeSse(res, {
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'thinking_delta', thinking: 'private reasoning' },
  });
  writeSse(res, { type: 'content_block_stop', index: 0 });
  writeSse(res, {
    type: 'content_block_start',
    index: 1,
    content_block: { type: 'redacted_thinking', data: '' },
  });
  writeSse(res, {
    type: 'content_block_delta',
    index: 1,
    delta: { type: 'redacted_thinking_delta', data: 'opaque' },
  });
  writeSse(res, { type: 'content_block_stop', index: 1 });
  writeSse(res, {
    type: 'content_block_start',
    index: 2,
    content_block: { type: 'text', text: '' },
  });
  writeSse(res, {
    type: 'content_block_delta',
    index: 2,
    delta: { type: 'text_delta', text: '保留 `git ' },
  });
  writeSse(res, {
    type: 'content_block_delta',
    index: 2,
    delta: { type: 'text_delta', text: 'status`。' },
  });
  writeSse(res, { type: 'content_block_stop', index: 2 });
  writeSse(res, {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { output_tokens: 20 },
  });
  writeSse(res, { type: 'message_stop' });
  res.end();
};

test('enhancement streams the draft to the default model and enforces idle rather than total time', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-text-enhancement-'));
  const calls: unknown[] = [];
  let reply: unknown;
  let forceJson = false;
  let mixedBlocks = false;
  let mode: UpstreamMode = 'reply';
  const upstream = new EventEmitter();
  const gateway = createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.end('{}');
      return;
    }
    req.setEncoding('utf8');
    let raw = '';
    for await (const chunk of req) raw += String(chunk);
    const parsedBody = JSON.parse(raw) as { stream?: boolean };
    calls.push({ url: req.url, auth: req.headers.authorization, body: parsedBody });
    if (mode === 'hang') {
      res.once('close', () => upstream.emit('disconnected'));
      upstream.emit('arrived');
      return;
    }
    if (mode === 'stall') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      writeSse(res, { type: 'message_start', message: { usage: { input_tokens: 1 } } });
      res.once('close', () => upstream.emit('stall-disconnected'));
      return;
    }
    if (mode === 'stream-error') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      writeSse(res, { type: 'message_start', message: { usage: { input_tokens: 1 } } });
      writeSse(res, {
        type: 'error',
        error: { type: 'overloaded_error', message: 'Upstream overloaded' },
      });
      res.end();
      return;
    }
    if (mode === 'slow-active') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      writeSse(res, { type: 'message_start', message: { usage: { input_tokens: 1 } } });
      writeSse(res, {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      });
      for (let index = 0; index < 6; index += 1) {
        await delay(15);
        writeSse(res, {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: `片段${index} ` },
        });
      }
      writeSse(res, { type: 'content_block_stop', index: 0 });
      writeSse(res, {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: 12 },
      });
      writeSse(res, { type: 'message_stop' });
      res.end();
      return;
    }
    if (!parsedBody.stream || forceJson) {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(reply));
      return;
    }
    if (mixedBlocks) {
      sseMixedBlocks(res);
      return;
    }
    const replyText =
      typeof reply === 'object' &&
      reply !== null &&
      Array.isArray((reply as { content?: unknown[] }).content)
        ? (reply as { content: Array<{ type: string; text?: string }> }).content
            .filter((block) => block.type === 'text')
            .map((block) => block.text ?? '')
            .join('')
        : String(reply);
    sseText(res, replyText);
  });
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    gateway.closeAllConnections();
    return new Promise<void>((resolve) => gateway.close(() => resolve()));
  });
  const gatewayAddress = gateway.address();
  assert.ok(gatewayAddress && typeof gatewayAddress === 'object');
  const app = await createApp({ root: directory, data: directory });
  t.after(() => app.close());
  // Registered after app.close() so the SQLite files are unlocked first; maxRetries absorbs
  // the brief EBUSY window on Windows after the last database handle is released.
  t.after(() =>
    rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }),
  );
  app.store.setConfig({
    ...app.store.config(),
    gateway: `http://127.0.0.1:${gatewayAddress.port}/v1`,
    model: 'workbench-primary',
    managedGateway: false,
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  const { csrfToken } = z
    .object({ csrfToken: z.string() })
    .parse(await fetch(origin + '/api/bootstrap').then((res) => res.json()));
  const source = '  先只读检查 ./x.ts，保留 `git status`  ';
  const request = (signal?: AbortSignal, input: unknown = { kind: 'instruction', text: source }) =>
    fetch(origin + '/api/text-enhancements', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-atelier-token': csrfToken },
      body: JSON.stringify(input),
      signal,
    });
  const result = (text: string, stop_reason = 'end_turn') => ({
    stop_reason,
    content: [{ type: 'text', text }],
  });

  const writableLimits = enhancementLimits as {
    idleTimeoutMs: number;
    totalTimeoutMs: number;
  };
  const originalLimits = { ...enhancementLimits };
  writableLimits.idleTimeoutMs = 60;
  writableLimits.totalTimeoutMs = 5_000;
  t.after(() => Object.assign(writableLimits, originalLimits));

  reply = result('先只读检查 ./x.ts，执行 `git status` 后汇报。');
  const success = await request();
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { text: '先只读检查 ./x.ts，执行 `git status` 后汇报。' });
  const sent = z
    .object({
      url: z.literal('/v1/messages'),
      auth: z.string().startsWith('Bearer '),
      body: z.strictObject({
        model: z.literal('workbench-primary'),
        system: z.string(),
        max_tokens: z.number(),
        messages: z.array(z.strictObject({ role: z.literal('user'), content: z.string() })),
        stream: z.literal(true),
      }),
    })
    .parse(calls[0]);
  assert.deepEqual(sent.body.messages, [{ role: 'user', content: source }]);
  assert.match(sent.body.system, /read-only/i);

  mixedBlocks = true;
  const multipleBlocks = await request();
  assert.equal(multipleBlocks.status, 200);
  assert.deepEqual(await multipleBlocks.json(), { text: '保留 `git status`。' });
  mixedBlocks = false;

  forceJson = true;
  for (const response of [
    result(' '),
    result('incomplete', 'max_tokens'),
    result('x'.repeat(32_001)),
    { content: [{ type: 'text', text: 'missing completion reason' }] },
    { stop_reason: 'end_turn', content: [{ type: 'tool_use' }] },
  ]) {
    reply = response;
    const invalid = await request();
    assert.equal(invalid.status, 502);
    assert.equal((await invalid.json()).error.code, 'TEXT_ENHANCEMENT_INVALID');
  }
  forceJson = false;
  const beforeInvalid = calls.length;
  for (const input of [
    { kind: 'instruction', text: ' ' },
    { kind: 'commit', text: 'draft' },
    { kind: 'instruction', text: 'draft', history: ['private'] },
  ]) {
    const invalid = await request(undefined, input);
    assert.equal(invalid.status, 400);
    await invalid.json();
  }
  assert.equal(calls.length, beforeInvalid);

  // 持续有事件的慢流不会被墙钟时间误杀，空闲计时器随每个事件重置。
  mode = 'slow-active';
  const slow = await request();
  assert.equal(slow.status, 200);
  const slowBody = z.object({ text: z.string() }).parse(await slow.json());
  assert.equal(slowBody.text, '片段0 片段1 片段2 片段3 片段4 片段5 ');

  // 首个事件后彻底静默：空闲超时触发 504，并主动断开上游连接。
  mode = 'stall';
  const stallDisconnected = once(upstream, 'stall-disconnected');
  const timedOut = await request();
  assert.equal(timedOut.status, 504);
  assert.equal((await timedOut.json()).error.code, 'TEXT_ENHANCEMENT_TIMEOUT');
  await stallDisconnected;

  // 流内错误事件映射为服务不可用，而不是无效内容。
  mode = 'stream-error';
  const streamFailure = await request();
  assert.equal(streamFailure.status, 502);
  assert.equal((await streamFailure.json()).error.code, 'TEXT_ENHANCEMENT_UNAVAILABLE');

  // 网关忽略 stream 标志时回退 JSON 路径，行为与非流式一致。
  mode = 'reply';
  forceJson = true;
  reply = result('先只读检查 ./x.ts，执行 `git status` 后汇报。');
  const fallback = await request();
  assert.equal(fallback.status, 200);
  assert.deepEqual(await fallback.json(), {
    text: '先只读检查 ./x.ts，执行 `git status` 后汇报。',
  });
  forceJson = false;

  // 客户端断开仍然立即取消上游请求，且不记为超时。
  mode = 'hang';
  const controller = new AbortController();
  const arrived = once(upstream, 'arrived');
  const disconnected = once(upstream, 'disconnected');
  const pending = assert.rejects(request(controller.signal), { name: 'AbortError' });
  await arrived;
  controller.abort();
  await pending;
  await disconnected;

  for (const table of ['sessions', 'messages', 'runs', 'pending_messages'])
    assert.deepEqual(app.store.db.prepare(`SELECT count(*) AS total FROM ${table}`).get(), {
      total: 0,
    });
});
