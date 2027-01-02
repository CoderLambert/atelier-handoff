/**
 * @file API Studio WebSocket 与 SSE 实时协议 SSRF 防护、心跳重连与记录脱敏单测。
 * @implementation 从原 api-studio-ssrf-and-security.test.ts 按主题拆分，覆盖 WebSocket/SSE SSRF 与 DNS 重绑定拦截、心跳 RTT、指数退避重连与会话记录脱敏导出。
 * @updated 2027-01-02T06:52:00+00:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDefined } from './helpers.js';
import { WebSocketServer } from 'ws';
import { redactGraphqlVariablesString } from '../../../examples/plugins/api-studio/src/shared/graphql.js';
import {
  buildEndpointAiPrompt,
  exportEndpointAsMarkdown,
  exportEndpointAsOpenApiSnippet,
} from '../../../examples/plugins/api-studio/src/shared/exporters.js';
import { validateWebSocketUrlSafety } from '../../../examples/plugins/api-studio/src/shared/ssrf.js';
import { createWsClientManager } from '../../../examples/plugins/api-studio/src/worker/ws-client.js';
import {
  buildSseDiagnosticPrompt,
  createSseParser,
} from '../../../examples/plugins/api-studio/src/shared/sse.js';
import { createSseClientManager } from '../../../examples/plugins/api-studio/src/worker/sse-client.js';
import { createEmptyEndpoint } from '../../../examples/plugins/api-studio/src/shared/types.js';

test('WebSocket SSRF validation, DNS rebinding block, live echo roundtrip, and secret redaction', async () => {
  // 1. Static protocol & SSRF validation
  assert.equal(validateWebSocketUrlSafety('ws://127.0.0.1:8080/ws').allowed, true);
  assert.equal(validateWebSocketUrlSafety('wss://echo.example.com/socket').allowed, true);
  assert.equal(validateWebSocketUrlSafety('http://127.0.0.1:8080').allowed, false);
  assert.equal(validateWebSocketUrlSafety('file:///etc/passwd').allowed, false);
  assert.equal(validateWebSocketUrlSafety('ws://169.254.169.254/latest/meta-data').allowed, false);
  assert.equal(validateWebSocketUrlSafety('wss://metadata.google.internal/ws').allowed, false);
  assert.equal(validateWebSocketUrlSafety('ws://[::ffff:169.254.169.254]/ws').allowed, false);

  const events: unknown[] = [];
  const mgr = createWsClientManager((ev) => events.push(ev));

  const env = {
    id: 'env-ws',
    name: 'Local',
    baseUrl: 'http://127.0.0.1',
    variables: [
      { id: 'v-ws', key: 'wsToken', value: '', secret: true, enabled: true, hasSecret: true },
    ],
    updatedAt: new Date().toISOString(),
  };
  const secrets = {
    async getEnvSecret(_envId: string, key: string) {
      return key === 'wsToken' ? 'ws_secret_token_98765' : null;
    },
    async setEnvSecret() {},
  };

  // 2. DNS-rebinding block
  const rebindState = await mgr.connect({
    url: 'ws://rebind.evil.test/socket',
    environment: env,
    secrets,
    dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
  });
  assert.equal(rebindState.status, 'error');
  assert.match(rebindState.lastError ?? '', /Blocked SSRF/i);

  // 3. Live local WebSocket echo server on 127.0.0.1 ephemeral port
  let receivedAuthHeader: string | undefined;
  let receivedProtocol: string | undefined;
  const wss = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    handleProtocols: (protocols) =>
      protocols.has('graphql-transport-ws') ? 'graphql-transport-ws' : false,
  });

  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;

  wss.on('connection', (sock, req) => {
    receivedAuthHeader = req.headers.authorization;
    receivedProtocol = sock.protocol;
    sock.on('message', (data) => {
      sock.send(`echo:${data.toString('utf8')}`);
    });
  });

  try {
    const connected = await mgr.connect({
      url: `ws://127.0.0.1:${port}/stream?token={{wsToken}}`,
      headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer {{wsToken}}', enabled: true }],
      protocols: ['graphql-transport-ws'],
      environment: env,
      secrets,
    });

    assert.equal(connected.status, 'connected');
    assert.equal(connected.protocol, 'graphql-transport-ws');
    assert.ok(!connected.redactedUrl.includes('ws_secret_token_98765'));
    assert.ok(connected.redactedUrl.includes('***REDACTED***'));
    assert.equal(receivedAuthHeader, 'Bearer ws_secret_token_98765');
    assert.equal(receivedProtocol, 'graphql-transport-ws');

    // Send message containing secret and await echoed frame
    const sendRes = mgr.send(JSON.stringify({ msg: 'hello', leak: 'ws_secret_token_98765' }));
    assert.equal(sendRes.ok, true);
    assert.ok(sendRes.frame);
    assert.ok(!requireDefined(sendRes.frame).payload.includes('ws_secret_token_98765'));
    assert.ok(requireDefined(sendRes.frame).payload.includes('***REDACTED***'));

    await new Promise<void>((resolve) => setTimeout(resolve, 120));
    const afterRecv = mgr.getState();
    const recvFrames = afterRecv.messages.filter((m) => m.direction === 'received');
    assert.equal(recvFrames.length, 1);
    assert.ok(requireDefined(recvFrames[0]).payload.startsWith('echo:'));
    assert.ok(!requireDefined(recvFrames[0]).payload.includes('ws_secret_token_98765'));
    assert.ok(requireDefined(recvFrames[0]).payload.includes('***REDACTED***'));

    // Disconnect & verify send fails cleanly when disconnected
    const disconnected = mgr.disconnect();
    assert.equal(disconnected.status, 'disconnected');
    const failedSend = mgr.send('should fail');
    assert.equal(failedSend.ok, false);

    // Clear message buffer
    const cleared = mgr.clear();
    assert.equal(cleared.messages.length, 0);
  } finally {
    mgr.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('Step 8 review regressions: stale WS connect race, raw URL query secret scrubbing, unclosed GQL var redaction, and MD/OpenAPI snippet GQL export', async () => {
  // 1. Unclosed malformed GraphQL variable string redaction
  const unclosed = redactGraphqlVariablesString('{"password": "unclosed_secret_val', []);
  assert.ok(!unclosed.includes('unclosed_secret_val'));
  assert.ok(unclosed.includes('***REDACTED***'));

  // 2. Cross-surface GraphQL variable secret scrubbing & Markdown/AI/OpenAPI snippet export
  const gqlEp = createEmptyEndpoint({
    name: 'Auth Mutation',
    method: 'POST',
    url: 'https://api.example.com/graphql',
    description: 'Uses shared_secret_val_999 for demo',
    body: {
      mode: 'graphql',
      content: '',
      graphql: {
        query: 'mutation Auth($secret: String!) { auth(secret: $secret) }',
        variables: '{"secret": "shared_secret_val_999"}',
        operationName: 'Auth',
      },
    },
  });
  const md = exportEndpointAsMarkdown(gqlEp, 'en');
  assert.ok(md.includes('GraphQL'), 'Markdown export must include GraphQL body section');
  assert.ok(
    !md.includes('shared_secret_val_999'),
    'Markdown export must scrub GraphQL variable secret',
  );

  const aiPrompt = buildEndpointAiPrompt(gqlEp, 'en');
  assert.ok(
    !aiPrompt.includes('shared_secret_val_999'),
    'AI prompt must scrub GraphQL variable secret',
  );

  const snippet = exportEndpointAsOpenApiSnippet(gqlEp);
  assert.ok(snippet.includes('requestBody'), 'OpenAPI snippet must include GraphQL requestBody');
  assert.ok(
    !snippet.includes('shared_secret_val_999'),
    'OpenAPI snippet must scrub GraphQL variable secret',
  );

  // 3. Stale WS connect() interrupted by disconnect() during async DNS lookup must not clobber state
  let resolveDns: ((recs: Array<{ address: string; family: number }>) => void) | undefined;
  const slowDnsPromise = new Promise<Array<{ address: string; family: number }>>((r) => {
    resolveDns = r;
  });
  const mgr = createWsClientManager(() => {});
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };
  const connectPromise = mgr.connect({
    url: 'ws://slow-rebind.example.test/ws',
    environment: null,
    secrets: noopSecrets,
    dnsLookup: () => slowDnsPromise,
  });
  await new Promise<void>((r) => setTimeout(r, 10));
  mgr.disconnect();
  requireDefined(resolveDns, 'resolveDns')([{ address: '169.254.169.254', family: 4 }]);
  await connectPromise;
  assert.equal(mgr.getState().status, 'disconnected');
  assert.equal(mgr.getState().lastError, undefined);
  mgr.dispose();

  // 4. Raw sensitive query param in WS URL is scrubbed from echoed frames
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  wss.on('connection', (sock) => {
    sock.on('message', (data) => sock.send(`echo:${data.toString('utf8')}`));
  });
  const mgr2 = createWsClientManager(() => {});
  try {
    const st = await mgr2.connect({
      url: `ws://127.0.0.1:${addr.port}/ws?api_key=raw_ws_key_777`,
      environment: null,
      secrets: noopSecrets,
    });
    assert.equal(st.status, 'connected');
    assert.ok(!st.redactedUrl.includes('raw_ws_key_777'));
    mgr2.send('ping raw_ws_key_777');
    await new Promise<void>((r) => setTimeout(r, 100));
    const recv = mgr2.getState().messages.find((m) => m.direction === 'received');
    assert.ok(recv);
    assert.ok(!requireDefined(recv).payload.includes('raw_ws_key_777'));
    assert.ok(requireDefined(recv).payload.includes('***REDACTED***'));
  } finally {
    mgr2.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('SSE client manager enforces SSRF/DNS rebinding/redirect blocks, streams live LLM deltas with TTFT, redacts secrets, and guards stale stop race', async () => {
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  // 1. Direct SSRF metadata block
  const mgr = createSseClientManager(() => {});
  const blocked = await mgr.connect({
    url: 'http://169.254.169.254/latest/meta-data/',
    environment: null,
    secrets: noopSecrets,
  });
  assert.equal(blocked.status, 'error');
  assert.ok(blocked.lastError?.toLowerCase().includes('ssrf'));

  // 2. DNS rebinding block
  const rebound = await mgr.connect({
    url: 'http://rebind-sse.example.test/events',
    environment: null,
    secrets: noopSecrets,
    dnsLookup: async () => [{ address: '::ffff:169.254.169.254', family: 6 }],
  });
  assert.equal(rebound.status, 'error');
  assert.ok(rebound.lastError?.toLowerCase().includes('ssrf'));

  // 3. Stale connect() cancelled by stop() during slow DNS lookup
  let resolveSlowDns: ((recs: Array<{ address: string; family: number }>) => void) | undefined;
  const slowDnsPromise = new Promise<Array<{ address: string; family: number }>>((r) => {
    resolveSlowDns = r;
  });
  const stalePromise = mgr.connect({
    url: 'http://slow-sse.example.test/events',
    environment: null,
    secrets: noopSecrets,
    dnsLookup: () => slowDnsPromise,
  });
  await new Promise<void>((r) => setTimeout(r, 10));
  mgr.stop();
  requireDefined(resolveSlowDns, 'resolveSlowDns')([{ address: '127.0.0.1', family: 4 }]);
  await stalePromise;
  assert.notEqual(mgr.getState().status, 'streaming');

  // 4. Live local SSE server: 3xx redirect to metadata blocked + valid POST LLM stream with secret redaction
  const httpMod = await import('node:http');
  let receivedAccept = '';
  let receivedBody = '';
  let receivedAuth = '';
  const server = httpMod.createServer((req, res) => {
    if (req.url === '/redirect-ssrf') {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
      return;
    }
    receivedAccept = String(req.headers['accept'] ?? '');
    receivedAuth = String(req.headers['authorization'] ?? '');
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      receivedBody = Buffer.concat(chunks).toString('utf8');
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Set-Cookie': 'session=secret_cookie_1234; HttpOnly',
      });
      res.write('data: {"choices":[{"delta":{"reasoning_content":"plan "}}]}\n\n');
      setTimeout(() => {
        res.write(
          'data: {"choices":[{"delta":{"content":"Hello sse_vault_secret_888 and raw_q_secret_777"}}]}\n\n',
        );
        res.write('data: [DONE]\n\n');
        res.end();
      }, 20);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const eventsSeen: string[] = [];
  const liveMgr = createSseClientManager((ev) => {
    if (ev.type === 'event') eventsSeen.push(ev.event.data);
  });

  try {
    // 3xx redirect to cloud metadata must be blocked
    const redir = await liveMgr.connect({
      url: `${baseUrl}/redirect-ssrf`,
      environment: null,
      secrets: noopSecrets,
    });
    assert.equal(redir.status, 'error');
    assert.ok(redir.lastError?.toLowerCase().includes('ssrf'));

    // Live POST SSE stream with vault secret + query secret
    const env = {
      id: 'env-sse',
      name: 'SSE Env',
      baseUrl,
      updatedAt: new Date().toISOString(),
      variables: [{ id: 'v1', key: 'apiKey', value: '', enabled: true, secret: true }],
    };
    const secretResolver = {
      async getEnvSecret(_envId: string, key: string) {
        return key === 'apiKey' ? 'sse_vault_secret_888' : null;
      },
      async setEnvSecret() {},
    };

    const st = await liveMgr.connect({
      method: 'POST',
      url: '{{baseUrl}}/v1/chat/completions?api_key=raw_q_secret_777',
      headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer {{apiKey}}', enabled: true }],
      body: { mode: 'json', content: '{"stream":true}' },
      environment: env,
      secrets: secretResolver,
    });
    assert.equal(st.status, 'streaming');
    assert.equal(receivedAccept, 'text/event-stream');
    assert.equal(receivedAuth, 'Bearer sse_vault_secret_888');
    assert.equal(receivedBody, '{"stream":true}');

    // Wait for stream completion
    await new Promise<void>((r) => setTimeout(r, 120));
    const finalState = liveMgr.getState();
    assert.equal(finalState.status, 'completed');
    assert.equal(finalState.httpStatus, 200);
    assert.equal(finalState.eventCount, 3);
    assert.equal(eventsSeen.length, 3);
    assert.ok(typeof finalState.ttftMs === 'number' && finalState.ttftMs >= 0);
    assert.equal(finalState.aggregatedReasoning, 'plan ');
    assert.ok(finalState.aggregatedText.includes('Hello '));
    // Secrets must be scrubbed everywhere: URL, response headers, event data, aggregated text, diagnostic prompt
    assert.ok(!finalState.redactedUrl.includes('raw_q_secret_777'));
    assert.equal(finalState.responseHeaders?.['set-cookie'], '***REDACTED***');
    assert.ok(!finalState.aggregatedText.includes('sse_vault_secret_888'));
    assert.ok(!finalState.aggregatedText.includes('raw_q_secret_777'));
    const prompt = buildSseDiagnosticPrompt(finalState, 'en');
    assert.ok(!prompt.includes('sse_vault_secret_888'));
    assert.ok(!prompt.includes('raw_q_secret_777'));
    assert.ok(prompt.includes('TTFT'));
  } finally {
    mgr.dispose();
    liveMgr.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Step 9 review regressions: cross-origin redirect strips API key headers, raw Bearer token scrubbing, premature close handling, and pre-truncation sizeBytes', async () => {
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  // 1. Pre-truncation sizeBytes on capped SSE event
  const capParser = createSseParser(10);
  const fullPayload = '0123456789abcdefghij'; // 20 bytes
  const capped = capParser.feed(`data: ${fullPayload}\n\n`);
  assert.equal(capped.length, 1);
  assert.equal(requireDefined(capped[0]).truncated, true);
  assert.equal(requireDefined(capped[0]).sizeBytes, 20);

  // 2. Cross-origin redirect strips X-API-Key & custom auth API key header + raw Bearer token scrubbing + premature close
  const httpMod = await import('node:http');
  let targetHeaders: Record<string, string | string[] | undefined> = {};
  const targetServer = httpMod.createServer((req, res) => {
    targetHeaders = { ...req.headers };
    if (req.url === '/abrupt') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: partial\n\n');
      setTimeout(() => req.socket.destroy(), 20);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: echoed standalone_raw_bearer_999\n\n');
    res.end();
  });
  await new Promise<void>((r) => targetServer.listen(0, '127.0.0.1', r));
  const tAddr = targetServer.address();
  assert.ok(tAddr && typeof tAddr === 'object');

  const originServer = httpMod.createServer((req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${tAddr.port}/final` });
    res.end();
  });
  await new Promise<void>((r) => originServer.listen(0, '127.0.0.1', r));
  const oAddr = originServer.address();
  assert.ok(oAddr && typeof oAddr === 'object');

  const mgr = createSseClientManager(() => {});
  try {
    // Cross-origin redirect (different port = different origin)
    const st = await mgr.connect({
      url: `http://127.0.0.1:${oAddr.port}/start`,
      headers: [
        {
          id: 'h1',
          key: 'Authorization',
          value: 'Bearer standalone_raw_bearer_999',
          enabled: true,
        },
        { id: 'h2', key: 'X-API-Key', value: 'cross_origin_secret_key_456', enabled: true },
      ],
      auth: { type: 'apikey', key: 'X-Custom-Auth', value: 'custom_auth_val_789', in: 'header' },
      environment: null,
      secrets: noopSecrets,
    });
    assert.ok(st.status === 'streaming' || st.status === 'completed');
    await new Promise<void>((r) => setTimeout(r, 80));
    assert.equal(targetHeaders['authorization'], undefined);
    assert.equal(targetHeaders['x-api-key'], undefined);
    assert.equal(targetHeaders['x-custom-auth'], undefined);
    const completed = mgr.getState();
    assert.equal(completed.status, 'completed');
    assert.ok(!requireDefined(completed.events[0]).data.includes('standalone_raw_bearer_999'));
    assert.ok(requireDefined(completed.events[0]).data.includes('***REDACTED***'));

    // Premature socket destroy transitions to error rather than staying streaming
    const abrupt = await mgr.connect({
      url: `http://127.0.0.1:${tAddr.port}/abrupt`,
      environment: null,
      secrets: noopSecrets,
    });
    assert.equal(abrupt.status, 'streaming');
    await new Promise<void>((r) => setTimeout(r, 100));
    assert.equal(mgr.getState().status, 'error');
  } finally {
    mgr.dispose();
    await new Promise<void>((r) => originServer.close(() => r()));
    await new Promise<void>((r) => targetServer.close(() => r()));
  }
});

test('Step 11 WebSocket heartbeat: ping/pong RTT measurement & payload mode with secret redaction', async () => {
  const { WebSocketServer } = await import('ws');
  const { createWsClientManager } =
    await import('../../../examples/plugins/api-studio/src/worker/ws-client.js');

  const receivedByServer: string[] = [];
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const wsUrl = `ws://127.0.0.1:${addr.port}/hb`;

  wss.on('connection', (sock) => {
    sock.on('message', (data) => {
      receivedByServer.push(data.toString('utf8'));
    });
  });

  const secrets = {
    getEnvSecret: async (_envId: string, key: string) =>
      key === 'hbToken' ? 'hb-vault-secret-999' : null,
    setEnvSecret: async () => {},
  };
  const env = {
    id: 'env-hb',
    name: 'HB',
    variables: [
      { id: 'v1', key: 'hbToken', value: '', secret: true, enabled: true, hasSecret: true },
    ],
    updatedAt: new Date().toISOString(),
  };

  const client = createWsClientManager(() => {});
  try {
    // 1. Protocol-level Ping/Pong RTT
    const st1 = await client.connect({
      url: wsUrl,
      heartbeat: { enabled: true, mode: 'ping', intervalMs: 120 },
      environment: env,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(st1.status, 'connected');
    await new Promise((r) => setTimeout(r, 320));
    const afterPing = client.getState();
    assert.ok((afterPing.pingsSent ?? 0) >= 1, 'should send at least 1 ping frame');
    assert.ok((afterPing.pongsReceived ?? 0) >= 1, 'should receive at least 1 pong frame');
    assert.equal(typeof afterPing.lastRttMs, 'number', 'should record lastRttMs on pong');
    assert.ok((afterPing.lastRttMs ?? -1) >= 0);

    client.disconnect();
    const pingsAfterDisconnect = client.getState().pingsSent ?? 0;
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(
      client.getState().pingsSent ?? 0,
      pingsAfterDisconnect,
      'heartbeat must stop after disconnect',
    );

    // 2. Payload mode with secret template redaction
    const st2 = await client.connect({
      url: wsUrl,
      heartbeat: {
        enabled: true,
        mode: 'payload',
        intervalMs: 120,
        payload: '{"type":"keepalive","token":"{{hbToken}}"}',
      },
      environment: env,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(st2.status, 'connected');
    await new Promise((r) => setTimeout(r, 260));
    const afterPayload = client.getState();
    assert.ok(
      receivedByServer.some((m) => m.includes('hb-vault-secret-999')),
      'server receives resolved payload',
    );
    const sentFrames = afterPayload.messages.filter((m) => m.direction === 'sent');
    assert.ok(sentFrames.length >= 1, 'sent heartbeat frame recorded');
    for (const f of sentFrames) {
      assert.equal(
        f.payload.includes('hb-vault-secret-999'),
        false,
        'vault secret must be redacted in stored frames',
      );
      assert.ok(f.payload.includes('***REDACTED***'));
    }
    client.disconnect();
  } finally {
    client.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('Step 11 WebSocket auto-reconnect: exponential backoff on server drop, suppressed on manual disconnect & SSRF block', async () => {
  const { WebSocketServer } = await import('ws');
  const { createWsClientManager } =
    await import('../../../examples/plugins/api-studio/src/worker/ws-client.js');

  let serverConnections = 0;
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const wsUrl = `ws://127.0.0.1:${addr.port}/reconnect`;

  wss.on('connection', (sock) => {
    serverConnections += 1;
    if (serverConnections === 1) {
      // Simulate unexpected server drop right after handshake
      setTimeout(() => sock.close(1011, 'Server restarting'), 40);
    }
  });

  const secrets = {
    getEnvSecret: async () => null,
    setEnvSecret: async () => {},
  };

  const statuses: string[] = [];
  const client = createWsClientManager((ev) => {
    if (ev.type === 'state') {
      statuses.push(ev.state.status);
    }
  });

  try {
    const initial = await client.connect({
      url: wsUrl,
      reconnect: { enabled: true, maxAttempts: 3, initialDelayMs: 80, maxDelayMs: 500 },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(initial.status, 'connected');

    // Wait for drop + reconnect
    await new Promise((r) => setTimeout(r, 320));
    const reconnectedState = client.getState();
    assert.equal(
      serverConnections,
      2,
      'client should automatically reconnect once after server drop',
    );
    assert.ok(statuses.includes('reconnecting'), 'should emit reconnecting status');
    assert.equal(reconnectedState.status, 'connected', 'should recover to connected state');
    assert.equal(reconnectedState.reconnectAttempt, 0, 'reconnectAttempt resets to 0 on open');

    // Explicit manual disconnect must NOT trigger reconnect
    client.disconnect();
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(serverConnections, 2, 'manual disconnect must not trigger reconnect');
    assert.equal(client.getState().status, 'disconnected');

    // SSRF-blocked target must NEVER schedule reconnect even when reconnect.enabled is true
    const blocked = await client.connect({
      url: 'ws://169.254.169.254/latest/meta-data',
      reconnect: { enabled: true, maxAttempts: 5, initialDelayMs: 50, maxDelayMs: 200 },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(blocked.status, 'error');
    assert.equal(blocked.nextReconnectAt, undefined);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      client.getState().status,
      'error',
      'SSRF-blocked URL must never enter reconnecting',
    );
  } finally {
    client.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('Step 11 WebSocket saved session redaction & Markdown/JSON transcript export', async () => {
  const {
    buildWsTranscriptFilename,
    exportWsTranscriptAsJson,
    exportWsTranscriptAsMarkdown,
    sanitizeWsSessionForSave,
  } = await import('../../../examples/plugins/api-studio/src/shared/exporters.js');

  const rawSession = {
    id: 'wss-1',
    name: '  Realtime Feed  ',
    url: 'wss://alice:topsecretpw@realtime.example.com/ws?token=literal-q-tok&room=lobby#access_token=frag-tok',
    protocols: ['graphql-transport-ws', ''],
    headers: [
      { id: 'h1', key: 'Authorization', value: 'Bearer sk-literal-bearer-123', enabled: true },
      { id: 'h2', key: 'X-Api-Key', value: '{{myApiKey}}', enabled: true },
      { id: 'h3', key: 'X-Auth-Template', value: 'Bearer {{wsToken}}', enabled: true },
      { id: 'h4', key: 'X-Client', value: 'api-studio', enabled: true },
    ],
    heartbeat: {
      enabled: true,
      intervalMs: 15000,
      mode: 'payload' as const,
      payload: '{"type":"ping","api_key":"hb-literal-key","keep":"{{hbVar}}"}',
    },
    reconnect: {
      enabled: true,
      maxAttempts: 5,
      initialDelayMs: 1000,
      maxDelayMs: 30000,
    },
    samplePayload: '{"action":"auth","password":"body-literal-pw","token":"{{sessionToken}}"}',
    updatedAt: '2026-12-19T12:00:00.000Z',
  };

  const sanitized = sanitizeWsSessionForSave(rawSession);
  assert.equal(sanitized.name, 'Realtime Feed');
  assert.equal(sanitized.url.includes('topsecretpw'), false, 'URL password must be redacted');
  assert.equal(
    sanitized.url.includes('literal-q-tok'),
    false,
    'sensitive query param must be redacted',
  );
  assert.equal(
    sanitized.url.includes('frag-tok'),
    false,
    'sensitive fragment param must be redacted',
  );
  assert.ok(sanitized.url.includes('room=lobby'), 'non-sensitive query param preserved');
  assert.deepEqual(sanitized.protocols, ['graphql-transport-ws']);
  assert.equal(sanitized.headers[0]?.value, '***REDACTED***', 'literal Authorization redacted');
  assert.equal(sanitized.headers[1]?.value, '{{myApiKey}}', 'template header value preserved');
  assert.equal(sanitized.headers[2]?.value, 'Bearer {{wsToken}}', 'Bearer template preserved');
  assert.equal(sanitized.headers[3]?.value, 'api-studio', 'non-sensitive header preserved');
  assert.equal(sanitized.heartbeat?.payload?.includes('hb-literal-key'), false);
  assert.ok(sanitized.heartbeat?.payload?.includes('{{hbVar}}'));
  assert.equal(sanitized.samplePayload?.includes('body-literal-pw'), false);
  assert.ok(sanitized.samplePayload?.includes('{{sessionToken}}'));

  const wsState = {
    status: 'connected' as const,
    url: 'wss://realtime.example.com/ws?token=leak-me',
    redactedUrl: 'wss://realtime.example.com/ws?token=***REDACTED***',
    protocol: 'graphql-transport-ws',
    connectedAt: '2026-12-19T12:00:00.000Z',
    heartbeat: { enabled: true, intervalMs: 30000, mode: 'ping' as const },
    pingsSent: 4,
    pongsReceived: 4,
    lastRttMs: 12,
    messages: [
      {
        id: 'f1',
        direction: 'sent' as const,
        payload: '{"auth":"Bearer leak-bearer-777"}',
        sizeBytes: 34,
        timestamp: '2026-12-19T12:00:01.000Z',
      },
      {
        id: 'f2',
        direction: 'received' as const,
        payload: 'hello ```fence``` world',
        sizeBytes: 23,
        timestamp: '2026-12-19T12:00:02.000Z',
      },
    ],
  };

  const md = exportWsTranscriptAsMarkdown(wsState, wsState.messages);
  assert.ok(md.includes('# WebSocket Transcript'));
  assert.ok(md.includes('Last RTT: 12 ms'));
  assert.equal(md.includes('leak-bearer-777'), false, 'MD export must scrub Bearer tokens');
  assert.ok(md.includes('\\`\\`\\`fence\\`\\`\\`'), 'MD export must escape triple backticks');

  const jsonStr = exportWsTranscriptAsJson(wsState, wsState.messages);
  const parsedJson = JSON.parse(jsonStr) as {
    frameCount: number;
    lastRttMs: number;
    frames: Array<{ payload: string }>;
  };
  assert.equal(parsedJson.frameCount, 2);
  assert.equal(parsedJson.lastRttMs, 12);
  assert.equal(parsedJson.frames[0]?.payload.includes('leak-bearer-777'), false);

  assert.equal(
    buildWsTranscriptFilename('wss://realtime.example.com/ws?token=secret', 'markdown'),
    'realtime-example-com-ws-ws-transcript.md',
  );
  assert.equal(
    buildWsTranscriptFilename('wss://realtime.example.com/ws?token=secret', 'json'),
    'realtime-example-com-ws-ws-transcript.json',
  );
});

test('Step 11 review regressions: transcript JSON/query redaction, literal heartbeat secret scrubbing, URL-derived payload scrubbing, DNS rebinding on reconnect, exhaustion & dispose cleanup', async () => {
  const { WebSocketServer } = await import('ws');
  const { createWsClientManager } =
    await import('../../../examples/plugins/api-studio/src/worker/ws-client.js');
  const { exportWsTranscriptAsJson, exportWsTranscriptAsMarkdown, sanitizeWsSessionForSave } =
    await import('../../../examples/plugins/api-studio/src/shared/exporters.js');

  // 1. Transcript MD & JSON export must redact sensitive JSON keys AND query-style secrets (not just Bearer)
  const leakyWsState = {
    status: 'connected' as const,
    url: 'wss://api.example.com/ws',
    redactedUrl: 'wss://api.example.com/ws',
    heartbeat: {
      enabled: true,
      intervalMs: 15000,
      mode: 'payload' as const,
      payload: '{"api_key":"never-export"}',
    },
    messages: [
      {
        id: 'm1',
        direction: 'sent' as const,
        payload: '{"action":"login","api_key":"sk-json-leak-1","password":"pw-json-leak-2"}',
        sizeBytes: 70,
        timestamp: '2026-12-19T12:10:00.000Z',
      },
      {
        id: 'm2',
        direction: 'received' as const,
        payload: 'redirect https://example.com/cb?token=query-leak-3&ok=1',
        sizeBytes: 54,
        timestamp: '2026-12-19T12:10:01.000Z',
      },
    ],
  };
  const md = exportWsTranscriptAsMarkdown(leakyWsState, leakyWsState.messages);
  const js = exportWsTranscriptAsJson(leakyWsState, leakyWsState.messages);
  for (const leak of ['sk-json-leak-1', 'pw-json-leak-2', 'query-leak-3', 'never-export']) {
    assert.equal(md.includes(leak), false, `MD transcript leaked ${leak}`);
    assert.equal(js.includes(leak), false, `JSON transcript leaked ${leak}`);
  }
  const parsedJs = JSON.parse(js) as { heartbeat?: Record<string, unknown> };
  assert.equal(
    'payload' in (parsedJs.heartbeat ?? {}),
    false,
    'JSON export heartbeat omits payload key',
  );

  // 2. sanitizeWsSessionForSave scrubs URL-extracted literal secrets echoed in samplePayload & key=value payloads
  const urlDerived = sanitizeWsSessionForSave({
    id: 'wss-2',
    name: 'URL Secret Cross-Ref',
    url: 'wss://rt.example.com/ws?token=url-tok-secret-88',
    protocols: [],
    headers: [],
    heartbeat: {
      enabled: true,
      intervalMs: 10000,
      mode: 'payload',
      payload: 'token=kv-hb-secret-77&ping=1',
    },
    samplePayload: '{"sid":"url-tok-secret-88","ok":true}',
    updatedAt: '2026-12-19T12:10:00.000Z',
  });
  assert.equal(
    urlDerived.samplePayload?.includes('url-tok-secret-88'),
    false,
    'URL literal secret scrubbed from samplePayload',
  );
  assert.equal(
    urlDerived.heartbeat?.payload?.includes('kv-hb-secret-77'),
    false,
    'key=value secret scrubbed from heartbeat.payload',
  );

  // 3. Worker state.heartbeat.payload & stored sent heartbeat frames scrub literal secrets (not in vault)
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const wsUrl = `ws://127.0.0.1:${addr.port}/sec`;

  const secrets = {
    getEnvSecret: async () => null,
    setEnvSecret: async () => {},
  };

  let conns = 0;
  wss.on('connection', (sock) => {
    conns += 1;
    if (conns === 2) {
      // Drop immediately for DNS rebinding reconnect test
      setTimeout(() => sock.close(1011, 'Drop for rebind'), 30);
    }
  });

  const client = createWsClientManager(() => {});
  try {
    const st = await client.connect({
      url: wsUrl,
      heartbeat: {
        enabled: true,
        mode: 'payload',
        intervalMs: 110,
        payload: '{"type":"hb","api_key":"literal-hb-leak-44"}',
      },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(st.status, 'connected');
    assert.equal(
      st.heartbeat?.payload?.includes('literal-hb-leak-44'),
      false,
      'state.heartbeat.payload must scrub literal secrets',
    );
    await new Promise((r) => setTimeout(r, 220));
    const sentFrames = client.getState().messages.filter((m) => m.direction === 'sent');
    assert.ok(sentFrames.length >= 1);
    for (const f of sentFrames) {
      assert.equal(
        f.payload.includes('literal-hb-leak-44'),
        false,
        'stored sent heartbeat frame must scrub literal secrets',
      );
    }
    client.disconnect();

    // 4. DNS rebinding on reconnect attempt 2: attempt 1 resolves to 127.0.0.1 and drops; attempt 2 resolves to 169.254.169.254 -> blocked & stops
    let lookupCalls = 0;
    const rebindClient = createWsClientManager(() => {});
    try {
      const s1 = await rebindClient.connect({
        url: `ws://rebind.example.test:${addr.port}/sec`,
        reconnect: { enabled: true, maxAttempts: 3, initialDelayMs: 60, maxDelayMs: 200 },
        environment: null,
        secrets,
        blockCloudMetadata: true,
        dnsLookup: async () => {
          lookupCalls += 1;
          // Pre-connect + ws handshake for attempt 1 return 127.0.0.1; subsequent calls for attempt 2 return cloud metadata IP
          if (lookupCalls <= 2) {
            return [{ address: '127.0.0.1', family: 4 }];
          }
          return [{ address: '169.254.169.254', family: 4 }];
        },
      });
      assert.equal(s1.status, 'connected');
      await new Promise((r) => setTimeout(r, 260));
      const afterRebind = rebindClient.getState();
      assert.equal(
        afterRebind.status,
        'error',
        'DNS rebinding on reconnect must block and set error',
      );
      assert.equal(
        afterRebind.nextReconnectAt,
        undefined,
        'SSRF block on reconnect must stop further retries',
      );
      assert.ok((afterRebind.lastError ?? '').includes('Blocked SSRF'));
    } finally {
      rebindClient.dispose();
    }
  } finally {
    client.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }

  // 5. Initial connect() to closed port with reconnect enabled settles as 'reconnecting' and exhausts cleanly
  const closedWss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => closedWss.once('listening', () => resolve()));
  const closedAddr = closedWss.address();
  assert.ok(closedAddr && typeof closedAddr === 'object');
  const closedPort = closedAddr.port;
  await new Promise<void>((resolve) => closedWss.close(() => resolve()));

  const exhaustClient = createWsClientManager(() => {});
  try {
    const firstRes = await exhaustClient.connect({
      url: `ws://127.0.0.1:${closedPort}/closed`,
      reconnect: { enabled: true, maxAttempts: 1, initialDelayMs: 60, maxDelayMs: 120 },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(
      firstRes.status,
      'reconnecting',
      'initial failed connect with auto-reconnect enabled settles as reconnecting',
    );
    assert.equal(firstRes.reconnectAttempt, 1);
    assert.ok(firstRes.nextReconnectAt);
    await new Promise((r) => setTimeout(r, 220));
    const exhausted = exhaustClient.getState();
    assert.equal(exhausted.nextReconnectAt, undefined);
    assert.ok(
      exhausted.messages.some((m) => m.payload.includes('max reconnect attempts 1 reached')),
      'exhausted reconnect logs max attempts message',
    );
  } finally {
    exhaustClient.dispose();
  }

  // 6. dispose() cancels active reconnectTimer cleanly
  let eventsAfterDispose = 0;
  let isDisposed = false;
  const disposeClient = createWsClientManager(() => {
    if (isDisposed) eventsAfterDispose += 1;
  });
  const pendingRes = await disposeClient.connect({
    url: `ws://127.0.0.1:${closedPort}/dispose-test`,
    reconnect: { enabled: true, maxAttempts: 5, initialDelayMs: 80, maxDelayMs: 200 },
    environment: null,
    secrets,
    blockCloudMetadata: true,
  });
  assert.equal(pendingRes.status, 'reconnecting');
  isDisposed = true;
  disposeClient.dispose();
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(eventsAfterDispose, 0, 'no events emitted after dispose() cancels reconnect timer');
});
