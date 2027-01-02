/**
 * @file 验证托管 Shunt 转发的标识、MCP 延迟加载请求改写、流式响应和取消边界。
 * @implementation 用隔离 HTTP 上游检查认证、并发请求标识唯一性、DeferredToolPlaceholder/defer_loading 剥离与 tool_reference 展开、Content-Length 重算、/compact 后防重锁及错误和压缩响应透传。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { openManagedShuntRequestIds } from '../../server/modules/gateway/managed/shunt-request-ids.js';
import { RunEnvironment } from '../../server/modules/runs/run-environment.js';
import type { AppConfig } from '../../shared/types.js';

test(
  'managed relay supplies distinct response IDs without changing compressed bytes or request lifecycle',
  { timeout: 8000 },
  async () => {
    const credentials = 'synthetic-managed-token';
    const received: string[] = [];
    let onCancel = () => {};
    const canceled = new Promise<void>((resolve) => {
      onCancel = resolve;
    });
    const upstream = createServer(async (req, res) => {
      let text = '';
      for await (const chunk of req) text += chunk;
      received.push(text);
      if (req.url?.includes('cancel')) {
        res.once('close', onCancel);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: ready\n\n');
        return;
      }
      if (req.url?.includes('retry')) {
        res.writeHead(429, { 'Retry-After': '1' }).end('retry');
        return;
      }
      if (req.url?.includes('slow')) await delay(90);
      const encoded = gzipSync(text);
      res
        .writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Content-Encoding': 'gzip',
          'Content-Length': encoded.length,
          Connection: 'x-hop-test',
          'x-hop-test': 'drop-me',
          ...(text === 'existing' && { 'request-id': 'req_original' }),
        })
        .end(encoded);
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    const address = upstream.address();
    assert.ok(address && typeof address !== 'string');
    const gateway = `http://127.0.0.1:${address.port}`;
    const previousGateway = process.env.ATELIER_MANAGED_GATEWAY;
    const previousToken = process.env.ATELIER_MANAGED_GATEWAY_TOKEN;
    process.env.ATELIER_MANAGED_GATEWAY = gateway;
    process.env.ATELIER_MANAGED_GATEWAY_TOKEN = credentials;
    const config: AppConfig = {
      gateway,
      model: 'fixture',
      managedGateway: true,
      maxTurns: 8,
      timeoutMs: 8000,
    };
    const stop = new AbortController();
    const relay = await openManagedShuntRequestIds(config, credentials, stop.signal);
    assert.ok(relay);
    try {
      assert.equal(
        await openManagedShuntRequestIds(
          { ...config, managedGateway: false },
          credentials,
          stop.signal,
        ),
        undefined,
      );
      assert.equal((await fetch(relay.origin + '/v1/messages', { method: 'POST' })).status, 404);
      assert.deepEqual(received, []);
      const call = (body: string, path = '') =>
        fetch(relay.origin + '/v1/messages' + path, {
          method: 'POST',
          headers: { 'x-api-key': credentials },
          body,
        });
      const retry = await call('retry', '?retry');
      assert.equal(retry.status, 429);
      assert.equal(retry.headers.get('request-id'), null);
      assert.equal(await retry.text(), 'retry');
      const [slow, fast] = await Promise.all([call('slow', '?slow'), call('fast')]);
      assert.notEqual(slow.headers.get('request-id'), fast.headers.get('request-id'));
      for (const [response, text] of [
        [slow, 'slow'],
        [fast, 'fast'],
      ] as const) {
        assert.match(response.headers.get('request-id') ?? '', /^req_atelier_[a-f0-9-]{36}$/u);
        assert.equal(response.headers.get('x-hop-test'), null);
        assert.equal(response.headers.get('content-encoding'), 'gzip');
        assert.equal(await response.text(), text);
      }
      const existing = await call('existing');
      assert.equal(existing.headers.get('request-id'), 'req_original');
      assert.equal(await existing.text(), 'existing');
      const count = await call('count', '/count_tokens');
      assert.equal(count.headers.get('request-id'), null);
      assert.equal(await count.text(), 'count');
      const streaming = await call('cancel', '?cancel');
      assert.ok(streaming.body);
      const reader = streaming.body.getReader();
      assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: ready\n\n');
      stop.abort();
      await canceled;
      await assert.rejects(reader.read());
      await assert.rejects(call('closed'));
    } finally {
      await relay.close();
      upstream.closeAllConnections();
      await new Promise<void>((done) => upstream.close(() => done()));
      if (previousGateway === undefined) delete process.env.ATELIER_MANAGED_GATEWAY;
      else process.env.ATELIER_MANAGED_GATEWAY = previousGateway;
      if (previousToken === undefined) delete process.env.ATELIER_MANAGED_GATEWAY_TOKEN;
      else process.env.ATELIER_MANAGED_GATEWAY_TOKEN = previousToken;
    }
  },
);

test(
  'managed Shunt relay strips DeferredToolPlaceholder and defer_loading, expands tool_reference, recomputes Content-Length, strips tool-search beta headers, and preserves unlocked tools after /compact',
  { timeout: 8000 },
  async () => {
    const credentials = 'synthetic-managed-token-deferred';
    const captured: Array<{
      headers: Record<string, string | string[] | undefined>;
      rawBody: string;
      json: Record<string, unknown>;
    }> = [];

    const upstream = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const rawBody = Buffer.concat(chunks).toString('utf8');
      captured.push({
        headers: req.headers,
        rawBody,
        json: JSON.parse(rawBody) as Record<string, unknown>,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    const address = upstream.address();
    assert.ok(address && typeof address !== 'string');
    const gateway = `http://127.0.0.1:${address.port}`;
    const prevGateway = process.env.ATELIER_MANAGED_GATEWAY;
    const prevToken = process.env.ATELIER_MANAGED_GATEWAY_TOKEN;
    process.env.ATELIER_MANAGED_GATEWAY = gateway;
    process.env.ATELIER_MANAGED_GATEWAY_TOKEN = credentials;
    const config: AppConfig = {
      gateway,
      model: 'gpt-6.1-sol',
      managedGateway: true,
      maxTurns: 8,
      timeoutMs: 8000,
    };
    const stop = new AbortController();
    const relay = await openManagedShuntRequestIds(config, credentials, stop.signal);
    assert.ok(relay);
    try {
      const turn2Payload = {
        model: 'gpt-6.1-sol',
        stream: false,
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
            input_schema: { type: 'object', properties: { q: { type: 'string' } } },
            defer_loading: true,
          },
        ],
        messages: [
          { role: 'user', content: 'Find plane tools' },
          {
            role: 'assistant',
            content: [
              { type: 'tool_use', id: 'tu_1', name: 'ToolSearch', input: { query: 'plane' } },
            ],
          },
          {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'tu_1',
                content: [
                  { type: 'tool_reference', tool_name: 'mcp__atelier__external_0_0_plane_list' },
                ],
              },
            ],
          },
        ],
      };

      const res1 = await fetch(`${relay.origin}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${credentials}`,
          'anthropic-beta':
            'claude-code-20250219,advanced-tool-use-2025-11-20,tool-search-tool-2025-10-19,effort-2025-11-24',
        },
        body: JSON.stringify(turn2Payload),
      });
      assert.equal(res1.status, 200);
      const req1 = captured[0];
      assert.ok(req1);
      assert.equal(Number(req1.headers['content-length']), Buffer.byteLength(req1.rawBody, 'utf8'));
      assert.equal(req1.headers['anthropic-beta'], 'claude-code-20250219,effort-2025-11-24');
      const forwardedTools1 = req1.json.tools as Array<Record<string, unknown>>;
      assert.deepEqual(
        forwardedTools1.map((t) => t.name),
        ['Read', 'ToolSearch', 'mcp__atelier__external_0_0_plane_list'],
      );
      assert.equal(
        forwardedTools1.some((t) => 'defer_loading' in t),
        false,
      );
      assert.equal(req1.rawBody.includes('tool_reference'), false);
      assert.match(req1.rawBody, /plane\/list_projects/u);

      // Post-/compact turn without tool_reference in messages keeps unlocked tool alive for Shunt
      const postCompactPayload = {
        model: 'gpt-6.1-sol',
        stream: false,
        tools: turn2Payload.tools,
        messages: [
          { role: 'user', content: 'Compacted summary' },
          { role: 'assistant', content: [{ type: 'text', text: 'Ready' }] },
          { role: 'user', content: 'Continue with Plane' },
        ],
      };
      const res2 = await fetch(`${relay.origin}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${credentials}`,
        },
        body: JSON.stringify(postCompactPayload),
      });
      assert.equal(res2.status, 200);
      const forwardedTools2 = (captured[1]?.json.tools ?? []) as Array<Record<string, unknown>>;
      assert.deepEqual(
        forwardedTools2.map((t) => t.name),
        ['Read', 'ToolSearch', 'mcp__atelier__external_0_0_plane_list'],
      );

      // RunEnvironment wires managed-shunt through the deferred loopback relay and sets ENABLE_TOOL_SEARCH=true
      const sdkDir = await mkdtemp(join(tmpdir(), 'shunt-run-env-'));
      const runEnv = new RunEnvironment({
        native: false,
        sdkDirectory: sdkDir,
        event: () => {},
      });
      try {
        const prepared = await runEnv.prepare({
          config,
          modelId: 'gpt-6.1-sol',
          signal: stop.signal,
          skills: [],
          automaticSkills: [],
          deferredToolLoading: true,
        });
        assert.equal(prepared.env.ENABLE_TOOL_SEARCH, 'true');
        assert.equal(prepared.env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS, undefined);
        assert.ok(
          prepared.env.ANTHROPIC_BASE_URL && prepared.env.ANTHROPIC_BASE_URL !== gateway,
          'expected RunEnvironment to route managed-shunt through loopback relay',
        );
      } finally {
        await runEnv.dispose(async () => undefined);
        await rm(sdkDir, { recursive: true, force: true });
      }
    } finally {
      await relay.close();
      upstream.closeAllConnections();
      await new Promise<void>((done) => upstream.close(() => done()));
      if (prevGateway === undefined) delete process.env.ATELIER_MANAGED_GATEWAY;
      else process.env.ATELIER_MANAGED_GATEWAY = prevGateway;
      if (prevToken === undefined) delete process.env.ATELIER_MANAGED_GATEWAY_TOKEN;
      else process.env.ATELIER_MANAGED_GATEWAY_TOKEN = prevToken;
    }
  },
);
