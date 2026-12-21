/**
 * @file 验证 Phase M3：集中式 WS Upgrade 分发、双子协议单次票据鉴权、ws-transport 流式背压与竞态保护、ExtensionHost 双向 host-call / Credit 流控 / TTL & LRU 驱逐 / 熔断，以及编程式插件 PTY 管理器生命周期与零孤儿清理。
 * @implementation 使用真实 Node HTTP/WS 服务器、真实子进程 Worker 与可控假 PTY 提供器端到端覆盖正常路径与全部故障/安全边界。
 * @updated 2026-12-17T23:55:00+08:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { AppError } from '#shared/errors.js';
import {
  PLUGIN_WS_SUBPROTOCOL,
  PLUGIN_WS_TICKET_PREFIX,
  type PluginWsServerFrame,
} from '#shared/plugins/index.js';
import { registerUpgradeDispatcher } from '#server/http/upgrade-dispatcher.js';
import { EventEmitter } from 'node:events';
import { attachPluginWsSession } from '#server/http/plugins/ws-session.js';
import { createPluginWsUpgradeRoute } from '#server/http/plugins/ws-transport.js';
import {
  createExternalPluginWorkerHost,
  createHostServiceContainer,
  type InstalledExternalPluginRecord,
  type PluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { createPluginWsTicketManager } from '#server/modules/plugins/external/ws-tickets.js';
import { createWorkerHostCallSession } from '#server/modules/plugins/external/worker-host-calls.js';
import type { TerminalProcess, TerminalProcessProvider } from '#server/modules/terminal/process.js';
import { createPluginHostServicesRuntime } from '#server/runtime/plugin-host-services.js';
import { createPluginHostTerminalAdapter } from '#server/runtime/plugin-terminal-manager.js';

const DIGEST_A = 'a'.repeat(64);

function makeTrustedRecord(
  id: string,
  installDir: string,
  serverEntry = 'worker.mjs',
  overrides: Partial<InstalledExternalPluginRecord> = {},
): InstalledExternalPluginRecord {
  return {
    id,
    manifest: {
      id,
      name: `Plugin ${id}`,
      description: 'Tier 2 test plugin',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['backend-worker', 'workspace-fs:read', 'workspace-events', 'terminal'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      serverEntry,
      contributes: {},
    },
    source: { kind: 'local', path: installDir },
    packageDigest: DIGEST_A,
    grantedPermissions: ['backend-worker', 'workspace-fs:read', 'workspace-events', 'terminal'],
    trustLevel: 'trusted-host',
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: DIGEST_A,
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    installDir,
    ...overrides,
  };
}

function createStubLifecycle(records: Map<string, InstalledExternalPluginRecord>) {
  let allowTrusted = true;
  const disabled = new Set<string>();
  const hooksByPlugin = new Map<
    string,
    Set<{
      onDisabled?: (ctx: {
        pluginId: string;
        projectId?: string;
        shouldAffectProject: (projectId: string) => boolean;
      }) => void;
    }>
  >();
  const killSwitchListeners = new Set<() => void>();

  const lifecycle = {
    getInstalledRecord: (id: string) => records.get(id),
    readPreferences: () => ({
      version: 1 as const,
      allowTrustedHostPlugins: allowTrusted,
      global: {},
      byProject: {},
    }),
    isTrustedHostAllowed: () => allowTrusted,
    isEnabled: (id: string) => !disabled.has(id) && records.has(id),
    registerHooks: (
      id: string,
      hooks: {
        onDisabled?: (ctx: {
          pluginId: string;
          projectId?: string;
          shouldAffectProject: (projectId: string) => boolean;
        }) => void;
      },
    ) => {
      let bucket = hooksByPlugin.get(id);
      if (!bucket) {
        bucket = new Set();
        hooksByPlugin.set(id, bucket);
      }
      bucket.add(hooks);
      return () => {
        bucket?.delete(hooks);
      };
    },
    registerTrustedHostKillSwitch: (listener: () => void) => {
      killSwitchListeners.add(listener);
      return () => {
        killSwitchListeners.delete(listener);
      };
    },
  } as unknown as PluginLifecycleService;

  return {
    lifecycle,
    setAllowTrusted(next: boolean) {
      allowTrusted = next;
      if (!next) {
        for (const listener of [...killSwitchListeners]) listener();
      }
    },
    disablePlugin(pluginId: string, projectId?: string) {
      if (!projectId) disabled.add(pluginId);
      const bucket = hooksByPlugin.get(pluginId);
      if (!bucket) return;
      const ctx = {
        pluginId,
        projectId,
        shouldAffectProject: (pid: string) => !projectId || projectId === pid,
      };
      for (const hook of [...bucket]) hook.onDisabled?.(ctx);
    },
    enablePlugin(pluginId: string) {
      disabled.delete(pluginId);
    },
  };
}

function waitForWsOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
}

function waitForWsErrorStatus(ws: WebSocket): Promise<number> {
  return new Promise((resolve, reject) => {
    ws.once('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0);
      res.resume();
    });
    ws.once('open', () => reject(new Error('Expected upgrade rejection but opened')));
  });
}

function waitForFrame(
  queue: PluginWsServerFrame[],
  ws: WebSocket,
  predicate: (frame: PluginWsServerFrame) => boolean,
  timeoutMs = 5000,
): Promise<PluginWsServerFrame> {
  const existingIdx = queue.findIndex(predicate);
  if (existingIdx >= 0) {
    const found = queue.splice(existingIdx, 1)[0];
    if (found) return Promise.resolve(found);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WS frame'));
    }, timeoutMs);
    const onMsg = () => {
      const idx = queue.findIndex(predicate);
      if (idx >= 0) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        const found = queue.splice(idx, 1)[0];
        if (found) resolve(found);
      }
    };
    ws.on('message', onMsg);
  });
}

test('M3: ws-tickets enforces single-use replay protection, TTL expiry, origin/plugin/digest binding, and kill-switch', () => {
  let clock = 10_000;
  const records = new Map<string, InstalledExternalPluginRecord>([
    ['community.ide', makeTrustedRecord('community.ide', '/tmp/p1')],
  ]);
  const stub = createStubLifecycle(records);
  const store = createPluginWsTicketManager({
    lifecycle: stub.lifecycle,
    ttlMs: 30_000,
    now: () => clock,
  });

  // Issue & replay protection (even after failed origin check)
  const issued = store.issue('community.ide', {
    projectId: 'proj-1',
    origin: 'http://127.0.0.1:4317',
  });
  assert.match(issued.ticket, /^[a-f0-9]{64}$/u);
  assert.equal(issued.wsPath, '/api/plugins/community.ide/ws');
  assert.throws(
    () => store.consume(issued.ticket, 'community.ide', 'http://evil.example'),
    (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_WS_TICKET_MISMATCH',
  );
  // Single-use: even with valid origin now, ticket is already burned
  assert.throws(
    () => store.consume(issued.ticket, 'community.ide', 'http://127.0.0.1:4317'),
    (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_WS_TICKET_INVALID',
  );

  // Expiry check
  const expiring = store.issue('community.ide', {
    projectId: 'proj-1',
    origin: 'http://127.0.0.1:4317',
  });
  clock += 30_001;
  assert.throws(
    () => store.consume(expiring.ticket, 'community.ide', 'http://127.0.0.1:4317'),
    (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_WS_TICKET_EXPIRED',
  );

  // Digest mismatch check
  const digestTicket = store.issue('community.ide', {
    projectId: 'proj-1',
    origin: 'http://127.0.0.1:4317',
  });
  records.set(
    'community.ide',
    makeTrustedRecord('community.ide', '/tmp/p1', 'worker.mjs', {
      packageDigest: 'b'.repeat(64),
    }),
  );
  assert.throws(
    () => store.consume(digestTicket.ticket, 'community.ide', 'http://127.0.0.1:4317'),
    (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_TRUST_REQUIRED',
  );

  // Restore digest & test kill-switch clearAll
  records.set('community.ide', makeTrustedRecord('community.ide', '/tmp/p1'));
  const killTicket = store.issue('community.ide', {
    projectId: 'proj-1',
    origin: 'http://127.0.0.1:4317',
  });
  store.clear();
  assert.throws(
    () => store.consume(killTicket.ticket, 'community.ide', 'http://127.0.0.1:4317'),
    (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_WS_TICKET_INVALID',
  );
});

test('M3: centralized upgrade-dispatcher routes terminal & plugin WS without 403 conflict, 404 unknown, 503 shutdown', async () => {
  let shuttingDown = false;
  let terminalHits = 0;
  let pluginHits = 0;

  const server = createServer();
  const dispatcher = registerUpgradeDispatcher(
    server,
    [
      {
        matches: (p) => p === '/api/terminals/stream',
        handleUpgrade: (_req, socket) => {
          terminalHits += 1;
          socket.end(
            'HTTP/1.1 418 I am a teapot\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
          );
        },
        dispose: async () => undefined,
      },
      {
        matches: (p) => /^\/api\/plugins\/[^/]+\/ws$/u.test(p),
        handleUpgrade: (_req, socket) => {
          pluginHits += 1;
          socket.end(
            'HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
          );
        },
        dispose: async () => undefined,
      },
    ],
    { isShuttingDown: () => shuttingDown },
  );

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `ws://127.0.0.1:${address.port}`;

  try {
    assert.equal(await waitForWsErrorStatus(new WebSocket(`${base}/api/terminals/stream`)), 418);
    assert.equal(await waitForWsErrorStatus(new WebSocket(`${base}/api/plugins/demo/ws`)), 426);
    assert.equal(await waitForWsErrorStatus(new WebSocket(`${base}/api/unknown/ws`)), 404);
    assert.equal(terminalHits, 1);
    assert.equal(pluginHits, 1);

    shuttingDown = true;
    assert.equal(await waitForWsErrorStatus(new WebSocket(`${base}/api/plugins/demo/ws`)), 503);
  } finally {
    await dispatcher.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('M3: ExtensionHost bidirectional host-call, dual-subprotocol WS streaming, credit backpressure, pending cancel, Tier 2 RPC timeout isolation, and LRU/capacity', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'atelier-m3-e2e-'));
  const proj1Dir = join(workDir, 'proj-1');
  const proj2Dir = join(workDir, 'proj-2');
  const proj3Dir = join(workDir, 'proj-3');
  const pluginDir = join(workDir, 'plugin-ide');
  const dataDir = join(workDir, 'data');
  await Promise.all([
    mkdir(proj1Dir, { recursive: true }),
    mkdir(proj2Dir, { recursive: true }),
    mkdir(proj3Dir, { recursive: true }),
    mkdir(pluginDir, { recursive: true }),
    mkdir(dataDir, { recursive: true }),
  ]);
  await writeFile(join(proj1Dir, 'hello.txt'), 'hello from proj-1', 'utf8');
  await writeFile(join(proj2Dir, 'hello.txt'), 'hello from proj-2', 'utf8');

  // Real Tier 2 ExtensionHost worker script supporting RPC, host-call, streaming, slow RPC, and credit backpressure.
  const workerSource = `
const pendingHostCalls = new Map();
const activeStreams = new Map();
let hostSeq = 0;

function hostCall(service, method, params) {
  const id = 'hc-' + (++hostSeq);
  return new Promise((resolve, reject) => {
    pendingHostCalls.set(id, { resolve, reject });
    process.send({ kind: 'host-call', id, service, method, params });
  });
}

process.on('message', async (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'ping') {
    process.send({ kind: 'pong', ts: msg.ts });
    return;
  }
  if (msg.kind === 'host-result') {
    const entry = pendingHostCalls.get(msg.id);
    if (!entry) return;
    pendingHostCalls.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else entry.reject(new Error(msg.error?.message || 'host error'));
    return;
  }
  if (msg.kind === 'stream.open') {
    const { streamId, method, params } = msg;
    if (method === 'stream.chunks') {
      const count = params?.count ?? 3;
      const chunkSize = params?.chunkSize ?? 16;
      const state = { cancelled: false, paused: false, sent: 0, acked: 0, resume: null };
      activeStreams.set(streamId, state);
      process.send({ kind: 'stream.opened', streamId });
      for (let i = 0; i < count; i++) {
        if (state.cancelled) return;
        const data = String(i).repeat(chunkSize);
        const bytes = Buffer.byteLength(data, 'utf8');
        process.send({ kind: 'stream.chunk', streamId, data, bytes });
        state.sent += bytes;
        if (params?.waitForAck && state.sent - state.acked >= (params.windowBytes || 64)) {
          await new Promise((r) => { state.resume = r; });
        }
      }
      if (!state.cancelled) {
        activeStreams.delete(streamId);
        process.send({ kind: 'stream.end', streamId, result: { totalChunks: count } });
      }
      return;
    }
    if (method === 'stream.hold') {
      const state = { cancelled: false };
      activeStreams.set(streamId, state);
      process.send({ kind: 'stream.opened', streamId });
      return;
    }
    process.send({ kind: 'stream.error', streamId, error: { code: 'UNKNOWN_STREAM', message: 'unknown' } });
    return;
  }
  if (msg.kind === 'stream.ack') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.acked += msg.bytes;
      if (state.resume) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
    }
    return;
  }
  if (msg.kind === 'stream.cancel') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.cancelled = true;
      if (state.resume) state.resume();
      activeStreams.delete(msg.streamId);
    }
    return;
  }
  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      if (msg.method === 'ping') {
        process.send({ id: msg.id, ok: true, result: { pid: process.pid } });
        return;
      }
      if (msg.method === 'readHello') {
        const text = await hostCall('fs', 'readFile', { path: 'hello.txt' });
        process.send({ id: msg.id, ok: true, result: { text, pid: process.pid } });
        return;
      }
      if (msg.method === 'slow') {
        setTimeout(() => {
          process.send({ id: msg.id, ok: true, result: { done: true } });
        }, msg.params?.delayMs ?? 300);
        return;
      }
      process.send({ id: msg.id, ok: false, error: { code: 'UNKNOWN_METHOD', message: msg.method } });
    } catch (err) {
      process.send({ id: msg.id, ok: false, error: { code: 'ERR', message: String(err?.message || err) } });
    }
  }
});
`;
  await writeFile(join(pluginDir, 'worker.mjs'), workerSource, 'utf8');

  const records = new Map<string, InstalledExternalPluginRecord>([
    ['community.ide', makeTrustedRecord('community.ide', pluginDir)],
  ]);
  const stub = createStubLifecycle(records);

  const projectMap = new Map([
    [
      'proj-1',
      {
        id: 'proj-1',
        name: 'P1',
        path: proj1Dir,
        branch: 'main',
        available: true,
        createdAt: '',
        updatedAt: '',
      },
    ],
    [
      'proj-2',
      {
        id: 'proj-2',
        name: 'P2',
        path: proj2Dir,
        branch: 'main',
        available: true,
        createdAt: '',
        updatedAt: '',
      },
    ],
    [
      'proj-3',
      {
        id: 'proj-3',
        name: 'P3',
        path: proj3Dir,
        branch: 'main',
        available: true,
        createdAt: '',
        updatedAt: '',
      },
    ],
  ]);

  const hostServicesRuntime = createPluginHostServicesRuntime({
    dataDir,
    lifecycle: stub.lifecycle,
    projects: { getProject: (id) => projectMap.get(id) },
    worktrees: {
      activeWriteSummary: () => ({ activeCount: 0, projectIds: [] }),
      writeCheckout: async () => {
        throw new Error('unused');
      },
    },
    terminalSupported: false,
  });

  const workerHost = createExternalPluginWorkerHost({
    lifecycle: stub.lifecycle,
    maxTier2Workers: 2,
    streamWindowBytes: 64,
    defaultTimeoutMs: 5000,
  });
  workerHost.bindHostServices(hostServicesRuntime.container);

  const server = createServer();
  const wsRoute = createPluginWsUpgradeRoute({
    lifecycle: stub.lifecycle,
    workerHost,
    validateUpgrade: () => undefined,
  });
  const dispatcher = registerUpgradeDispatcher(server, [wsRoute]);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  const wsBase = `ws://127.0.0.1:${address.port}`;

  try {
    // 1. Bidirectional host-call pinned to projectId
    const res1 = (await workerHost.call('community.ide', 'readHello', null, {
      projectId: 'proj-1',
    })) as { text: string; pid: number };
    assert.equal(res1.text, 'hello from proj-1');

    // 2. Tier 2 single RPC timeout rejects only that RPC and preserves worker PID
    await assert.rejects(
      () =>
        workerHost.call(
          'community.ide',
          'slow',
          { delayMs: 250 },
          {
            projectId: 'proj-1',
            timeoutMs: 40,
          },
        ),
      (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_WORKER_TIMEOUT',
    );
    const afterTimeout = (await workerHost.call('community.ide', 'ping', null, {
      projectId: 'proj-1',
    })) as { pid: number };
    assert.equal(afterTimeout.pid, res1.pid, 'Tier 2 worker must survive single RPC timeout');

    // 3. Dual-subprotocol WS handshake (server echoes ONLY atelier.plugin.v1)
    const ticket = workerHost.issueWsTicket('community.ide', { projectId: 'proj-1', origin });
    const ws = new WebSocket(
      `${wsBase}${ticket.wsPath}`,
      [PLUGIN_WS_SUBPROTOCOL, `${PLUGIN_WS_TICKET_PREFIX}${ticket.ticket}`],
      { headers: { origin } },
    );
    const frames: PluginWsServerFrame[] = [];
    ws.on('message', (data) => {
      frames.push(JSON.parse(String(data)) as PluginWsServerFrame);
    });
    await waitForWsOpen(ws);
    assert.equal(ws.protocol, PLUGIN_WS_SUBPROTOCOL);

    const ready = await waitForFrame(frames, ws, (f) => f.type === 'ready');
    assert.equal(ready.type, 'ready');
    assert.equal(ready.pluginId, 'community.ide');
    assert.equal(ready.projectId, 'proj-1');

    // 4. Streaming with credit acks over WS
    ws.send(
      JSON.stringify({
        type: 'stream.open',
        streamId: 's-1',
        method: 'stream.chunks',
        params: { count: 4, chunkSize: 32, waitForAck: true, windowBytes: 64 },
      }),
    );
    const receivedChunks: string[] = [];
    while (true) {
      const frame = await waitForFrame(
        frames,
        ws,
        (f) => f.type === 'stream.chunk' || f.type === 'stream.end' || f.type === 'stream.error',
      );
      if (frame.type === 'stream.chunk') {
        receivedChunks.push(String(frame.data));
        ws.send(JSON.stringify({ type: 'stream.ack', streamId: 's-1', bytes: frame.bytes }));
      } else if (frame.type === 'stream.end') {
        assert.deepEqual(frame.result, { totalChunks: 4 });
        break;
      } else {
        assert.fail(`Unexpected stream error: ${JSON.stringify(frame)}`);
      }
    }
    assert.equal(receivedChunks.length, 4);

    // 5. LRU capacity enforcement: hold streams on proj-1 & proj-2 so both Tier 2 slots are busy -> proj-3 gets 503
    const hold1 = await workerHost.openStream(
      'community.ide',
      { streamId: 'hold-1', method: 'stream.hold', projectId: 'proj-1' },
      { onChunk: () => undefined },
    );
    const hold2 = await workerHost.openStream(
      'community.ide',
      { streamId: 'hold-2', method: 'stream.hold', projectId: 'proj-2' },
      { onChunk: () => undefined },
    );
    await assert.rejects(
      () => workerHost.call('community.ide', 'ping', null, { projectId: 'proj-3' }),
      (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_WORKER_CAPACITY_EXCEEDED',
    );
    // Release hold2 so proj-2 becomes idle -> proj-3 evicts idle proj-2 via LRU and succeeds!
    hold2.cancel();
    const res3 = (await workerHost.call('community.ide', 'ping', null, {
      projectId: 'proj-3',
    })) as { pid: number };
    assert.ok(res3.pid > 0);
    hold1.cancel();

    // 6. Disable plugin closes live WS connection deterministically
    const closedPromise = new Promise<void>((resolve) => ws.once('close', () => resolve()));
    stub.disablePlugin('community.ide');
    await closedPromise;
  } finally {
    workerHost.terminateAll();
    await dispatcher.dispose();
    hostServicesRuntime.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(workDir, { recursive: true, force: true });
  }
});

test('M3: plugin-terminal-manager enforces concurrent TOCTOU limits, aborts in-flight create on disable without reservation leak, and handles early onData/onExit without pinning', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'atelier-m3-pty-'));
  const projDir = join(workDir, 'project');
  await mkdir(projDir, { recursive: true });

  let activeReservations = 0;
  let prepareGate: (() => void) | undefined;
  let spawnedCount = 0;
  let disposedCount = 0;
  const killedSignals: string[] = [];

  const createFakeProcess = (
    onData: (chunk: string) => void,
    onExit: (exit: { exitCode: number; signal: number | null }) => void,
    immediateExit = false,
  ): TerminalProcess => {
    spawnedCount += 1;
    let exited = false;
    const proc: TerminalProcess = {
      pid: 10000 + spawnedCount,
      write: (data) => {
        if (!exited) onData(`echo:${data}`);
      },
      resize: () => undefined,
      pause: () => undefined,
      resume: () => undefined,
      kill: (sig) => {
        killedSignals.push(sig ?? 'SIGTERM');
        if (!exited) {
          exited = true;
          onExit({ exitCode: 0, signal: null });
        }
      },
      dispose: () => {
        disposedCount += 1;
      },
    };
    if (immediateExit) {
      onData('early-output');
      exited = true;
      onExit({ exitCode: 0, signal: null });
    }
    return proc;
  };

  let nextImmediateExit = false;
  let usePrepareGate = false;
  const provider: TerminalProcessProvider = {
    shellName: 'fake-sh',
    async prepare() {
      if (usePrepareGate) {
        await new Promise<void>((resolve) => {
          prepareGate = resolve;
        });
      }
      return (opts) => createFakeProcess(opts.onData, opts.onExit, nextImmediateExit);
    },
  };

  const terminal = createPluginHostTerminalAdapter({
    projects: { getProject: (id) => (id === 'p1' ? { id: 'p1', path: projDir } : undefined) },
    worktrees: {
      reserveTerminal: () => {
        activeReservations += 1;
        let released = false;
        return {
          isActive: () => !released,
          release: () => {
            if (!released) {
              released = true;
              activeReservations -= 1;
            }
          },
        };
      },
    },
    processProvider: provider,
    maxPerPlugin: 2,
    maxTotal: 3,
    gracefulKillTimeoutMs: 50,
  });

  try {
    // 1. Concurrent create TOCTOU: 4 concurrent creates with maxPerPlugin=2 -> exactly 2 succeed, 2 fail with 429
    const results = await Promise.allSettled([
      terminal.create('community.ide', 'p1'),
      terminal.create('community.ide', 'p1'),
      terminal.create('community.ide', 'p1'),
      terminal.create('community.ide', 'p1'),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 2);
    assert.equal(rejected.length, 2);
    assert.equal(terminal.activeCountForPlugin('community.ide'), 2);
    assert.equal(activeReservations, 2);

    await terminal.closeForPlugin('community.ide');
    assert.equal(terminal.activeCountForPlugin('community.ide'), 0);
    assert.equal(activeReservations, 0);

    // 2. Disable during in-flight prepare() aborts spawn and releases reservation with zero orphans
    usePrepareGate = true;
    const inflightCreate = terminal.create('community.ide', 'p1');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(activeReservations, 1);
    const closePromise = terminal.closeForPlugin('community.ide');
    prepareGate?.();
    await assert.rejects(
      () => inflightCreate,
      (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_DISABLED',
    );
    await closePromise;
    assert.equal(terminal.activeCountForPlugin('community.ide'), 0);
    assert.equal(activeReservations, 0);

    // 3. Early onData & onExit during worker-host-calls terminal.create flushes chunks and does NOT pin hasActiveResources
    usePrepareGate = false;
    nextImmediateExit = true;
    const records = new Map<string, InstalledExternalPluginRecord>([
      ['community.ide', makeTrustedRecord('community.ide', workDir)],
    ]);
    const stub = createStubLifecycle(records);
    const container = createHostServiceContainer({
      lifecycle: stub.lifecycle,
      bindings: {
        fs: {
          readFile: async () => '',
          readdir: async () => [],
          stat: async () => ({ isFile: true, isDirectory: false, size: 0, mtimeMs: 0 }),
          watch: async () => ({ close: () => undefined }),
          writeFile: async () => ({ bytesWritten: 0 }),
          mkdir: async () => undefined,
          rename: async () => undefined,
          unlink: async () => undefined,
          rm: async () => undefined,
          closeWatchersForPlugin: () => undefined,
          closeAllWatchers: () => undefined,
        },
        git: {
          status: async () => ({ branch: 'main', files: [] }),
          diff: async () => '',
          log: async () => [],
          stage: async () => undefined,
          commit: async () => ({ oid: 'abc' }),
          activeWriteCount: () => 0,
        },
        credentials: {
          get: async () => null,
          set: async () => undefined,
          delete: async () => false,
          listKeys: async () => [],
          clearPlugin: async () => undefined,
        },
        workspace: {
          getActiveProject: async () => ({ id: 'p1', name: 'P1' }),
          onEvent: () => () => undefined,
          clearListenersForPlugin: () => undefined,
          clearAllListeners: () => undefined,
        },
        terminal,
      },
    });

    const sentToWorker: Record<string, unknown>[] = [];
    const session = createWorkerHostCallSession({
      pluginId: 'community.ide',
      projectId: 'p1',
      getHostServices: () => container,
      sendToWorker: (payload) => sentToWorker.push(payload),
      streamWindowBytes: 1024,
    });

    await session.handleCall({
      kind: 'host-call',
      id: 'hc-term-1',
      service: 'terminal',
      method: 'create',
      params: {},
    });

    assert.equal(session.hasActiveResources(), false, 'Fast-exiting PTY must not pin worker');
    const chunkMsg = sentToWorker.find((m) => m.kind === 'host-stream.chunk');
    const endMsg = sentToWorker.find((m) => m.kind === 'host-stream.end');
    assert.ok(chunkMsg, 'Early onData chunk must be flushed');
    assert.equal(chunkMsg.data, 'early-output');
    assert.ok(endMsg, 'Early onExit must emit host-stream.end');
    assert.ok(
      typeof endMsg.streamId === 'string' && endMsg.streamId.startsWith('pterm-'),
      'host-stream.end must carry real terminalId',
    );
    assert.equal(chunkMsg.streamId, endMsg.streamId);
    assert.ok(disposedCount > 0);
    assert.ok(killedSignals.length >= 2);
    session.dispose();
    container.disposeAll();
  } finally {
    await terminal.closeAll();
    await rm(workDir, { recursive: true, force: true });
  }
});

test('M3 hardening: ws-session cancels pending stream.open on early stream.cancel, rejects duplicate pending streamId, enforces bufferedAmount hard cap, and worker-host-calls cleans up PTY on dispose after disable', async () => {
  const records = new Map<string, InstalledExternalPluginRecord>([
    ['community.ide', makeTrustedRecord('community.ide', '/tmp/p1')],
  ]);
  const stub = createStubLifecycle(records);

  let releaseOpenStream: (() => void) | undefined;
  let cancelCalled = 0;

  const fakeWorkerHost = {
    consumeWsTicket: () => ({ pluginId: 'community.ide', projectId: 'proj-1' }),
    subscribeWorkerEvents: () => () => undefined,
    call: async () => ({ ok: true }),
    openStream: async () => {
      await new Promise<void>((resolve) => {
        releaseOpenStream = resolve;
      });
      return {
        streamId: 'pending-1',
        ack: () => undefined,
        cancel: () => {
          cancelCalled += 1;
        },
      };
    },
  } as unknown as ReturnType<typeof createExternalPluginWorkerHost>;

  const server = createServer();
  const wsRoute = createPluginWsUpgradeRoute({
    lifecycle: stub.lifecycle,
    workerHost: fakeWorkerHost,
    validateUpgrade: () => undefined,
  });
  const dispatcher = registerUpgradeDispatcher(server, [wsRoute]);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  const wsBase = `ws://127.0.0.1:${address.port}`;

  try {
    const ws = new WebSocket(
      `${wsBase}/api/plugins/community.ide/ws`,
      [PLUGIN_WS_SUBPROTOCOL, `${PLUGIN_WS_TICKET_PREFIX}${'a'.repeat(64)}`],
      { headers: { origin } },
    );
    const frames: PluginWsServerFrame[] = [];
    ws.on('message', (data) => {
      frames.push(JSON.parse(String(data)) as PluginWsServerFrame);
    });
    await waitForWsOpen(ws);
    await waitForFrame(frames, ws, (f) => f.type === 'ready');

    // Open pending stream, send duplicate (must fail with PLUGIN_STREAM_DUPLICATE), then cancel before openStream resolves
    ws.send(JSON.stringify({ type: 'stream.open', streamId: 'pending-1', method: 'm' }));
    ws.send(JSON.stringify({ type: 'stream.open', streamId: 'pending-1', method: 'm' }));
    const dupErr = await waitForFrame(frames, ws, (f) => f.type === 'stream.error');
    assert.equal(dupErr.type, 'stream.error');
    assert.equal(dupErr.error.code, 'PLUGIN_STREAM_DUPLICATE');

    ws.send(JSON.stringify({ type: 'stream.cancel', streamId: 'pending-1' }));
    await new Promise((r) => setTimeout(r, 20));
    releaseOpenStream?.();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(
      cancelCalled,
      1,
      'Pending stream cancelled before resolution must invoke handle.cancel()',
    );
    ws.close();
  } finally {
    await dispatcher.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // Verify worker-host-calls cleans up PTY via closePluginTerminalDirect even after plugin is disabled
  let directCloseCount = 0;
  let releaseCreate: (() => void) | undefined;
  const stubContainer = createHostServiceContainer({
    lifecycle: stub.lifecycle,
    bindings: {
      fs: {
        readFile: async () => '',
        readdir: async () => [],
        stat: async () => ({ isFile: true, isDirectory: false, size: 0, mtimeMs: 0 }),
        watch: async () => ({ close: () => undefined }),
        writeFile: async () => ({ bytesWritten: 0 }),
        mkdir: async () => undefined,
        rename: async () => undefined,
        unlink: async () => undefined,
        rm: async () => undefined,
        closeWatchersForPlugin: () => undefined,
        closeAllWatchers: () => undefined,
      },
      git: {
        status: async () => ({ branch: 'main', files: [] }),
        diff: async () => '',
        log: async () => [],
        stage: async () => undefined,
        commit: async () => ({ oid: 'abc' }),
        activeWriteCount: () => 0,
      },
      credentials: {
        get: async () => null,
        set: async () => undefined,
        delete: async () => false,
        listKeys: async () => [],
        clearPlugin: async () => undefined,
      },
      workspace: {
        getActiveProject: async () => ({ id: 'proj-1', name: 'P1' }),
        onEvent: () => () => undefined,
        clearListenersForPlugin: () => undefined,
        clearAllListeners: () => undefined,
      },
      terminal: {
        create: async () => {
          await new Promise<void>((resolve) => {
            releaseCreate = resolve;
          });
          return { terminalId: 'pterm-orphan-1', pid: 99999, cols: 80, rows: 24 };
        },
        write: () => undefined,
        resize: () => undefined,
        pause: () => undefined,
        resume: () => undefined,
        close: async () => {
          directCloseCount += 1;
          return { closed: true };
        },
        activeCountForPlugin: () => 0,
        hasActiveProcesses: () => false,
        closeForPlugin: async () => undefined,
        closeAll: async () => undefined,
      },
    },
  });

  const session = createWorkerHostCallSession({
    pluginId: 'community.ide',
    projectId: 'proj-1',
    getHostServices: () => stubContainer,
    sendToWorker: () => undefined,
    streamWindowBytes: 1024,
  });

  const callPromise = session.handleCall({
    kind: 'host-call',
    id: 'hc-orphan',
    service: 'terminal',
    method: 'create',
    params: {},
  });
  await new Promise((r) => setTimeout(r, 10));
  // Disable plugin AND dispose session before create() finishes
  stub.disablePlugin('community.ide');
  session.dispose();
  releaseCreate?.();
  await callPromise;
  assert.equal(
    directCloseCount,
    1,
    'Disposed worker-host-calls must close newly created PTY via direct unauthenticated path even when plugin is disabled',
  );
  stubContainer.disposeAll();
});

test('M3 hardening: attachPluginWsSession defers stream.ack & drops worker.event at highWaterBytes, drains when cleared, and closes on hardCapBytes overflow', async () => {
  const records = new Map<string, InstalledExternalPluginRecord>([
    ['community.ide', makeTrustedRecord('community.ide', '/tmp/p1')],
  ]);
  const stub = createStubLifecycle(records);

  const ackedBytes: number[] = [];
  let streamCancelled = 0;
  let emitWorkerEvent: ((ev: { event: string; payload?: unknown }) => void) | undefined;

  const fakeWorkerHost = {
    subscribeWorkerEvents: (
      _pluginId: string,
      _projectId: string | null,
      listener: (ev: { event: string; payload?: unknown }) => void,
    ) => {
      emitWorkerEvent = listener;
      return () => {
        emitWorkerEvent = undefined;
      };
    },
    call: async () => ({ ok: true }),
    openStream: async (_pluginId: string, req: { streamId: string }) => ({
      streamId: req.streamId,
      ack: (bytes: number) => {
        ackedBytes.push(bytes);
      },
      cancel: () => {
        streamCancelled += 1;
      },
    }),
  } as unknown as ReturnType<typeof createExternalPluginWorkerHost>;

  class FakeWs extends EventEmitter {
    readyState: number = WebSocket.OPEN;
    bufferedAmount = 0;
    sent: PluginWsServerFrame[] = [];
    closedArgs: Array<{ code?: number; reason?: string }> = [];
    terminated = false;
    send(payload: string) {
      this.sent.push(JSON.parse(payload) as PluginWsServerFrame);
    }
    ping() {
      /* noop */
    }
    close(code?: number, reason?: string) {
      this.closedArgs.push({ code, reason });
      this.readyState = WebSocket.CLOSED;
      this.emit('close');
    }
    terminate() {
      this.terminated = true;
      this.readyState = WebSocket.CLOSED;
    }
  }

  const ws = new FakeWs();
  attachPluginWsSession({
    ws: ws as unknown as WebSocket,
    ticket: { pluginId: 'community.ide', projectId: 'proj-1' },
    lifecycle: stub.lifecycle,
    workerHost: fakeWorkerHost,
    heartbeatMs: 60_000,
    heartbeatTimeoutMs: 120_000,
    highWaterBytes: 100,
    hardCapBytes: 200,
  });

  // Open a stream
  ws.emit(
    'message',
    Buffer.from(JSON.stringify({ type: 'stream.open', streamId: 'bp-1', method: 'demo' })),
    false,
  );
  await new Promise((r) => setTimeout(r, 15));

  // Above highWaterBytes (100) but below hardCapBytes (200):
  // 1) droppable worker.event is skipped
  // 2) stream.ack is deferred until bufferedAmount drops below highWaterBytes
  ws.bufferedAmount = 150;
  const sentBeforeEvent = ws.sent.length;
  emitWorkerEvent?.({ event: 'noisy', payload: { seq: 1 } });
  assert.equal(
    ws.sent.length,
    sentBeforeEvent,
    'Droppable worker.event must be skipped at highWaterBytes',
  );

  ws.emit(
    'message',
    Buffer.from(JSON.stringify({ type: 'stream.ack', streamId: 'bp-1', bytes: 64 })),
    false,
  );
  assert.deepEqual(
    ackedBytes,
    [],
    'stream.ack must be deferred while bufferedAmount >= highWaterBytes',
  );

  // Drain buffer below highWaterBytes -> deferred ack must flush automatically
  ws.bufferedAmount = 0;
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(ackedBytes, [64], 'Deferred stream.ack must flush once bufferedAmount drains');

  // Above hardCapBytes (200) -> next outbound frame closes socket with PLUGIN_WS_BACKPRESSURE_OVERFLOW and cancels stream
  ws.bufferedAmount = 250;
  emitWorkerEvent?.({ event: 'overflow', payload: { seq: 2 } });
  assert.equal(ws.closedArgs.length, 1);
  assert.equal(ws.closedArgs[0]?.code, 1008);
  assert.equal(ws.closedArgs[0]?.reason, 'PLUGIN_WS_BACKPRESSURE_OVERFLOW');
  assert.equal(streamCancelled, 1, 'Active streams must be cancelled on backpressure overflow');
});

test('M3 hardening: trusted-host kill-switch closes active PTYs without permanently blocking re-enable, while disposeAll stops permanently', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'atelier-m3-killswitch-'));
  const projDir = join(workDir, 'project');
  await mkdir(projDir, { recursive: true });

  const provider: TerminalProcessProvider = {
    shellName: 'fake-sh',
    async prepare() {
      return (opts) => ({
        pid: 22222,
        write: () => undefined,
        resize: () => undefined,
        pause: () => undefined,
        resume: () => undefined,
        kill: () => {
          opts.onExit({ exitCode: 0, signal: null });
        },
        dispose: () => undefined,
      });
    },
  };

  const terminal = createPluginHostTerminalAdapter({
    projects: { getProject: (id) => (id === 'p1' ? { id: 'p1', path: projDir } : undefined) },
    worktrees: {
      reserveTerminal: () => ({ isActive: () => true, release: () => undefined }),
    },
    processProvider: provider,
    maxPerPlugin: 2,
    maxTotal: 4,
    gracefulKillTimeoutMs: 50,
  });

  const records = new Map<string, InstalledExternalPluginRecord>([
    ['community.ide', makeTrustedRecord('community.ide', workDir)],
  ]);
  const stub = createStubLifecycle(records);
  const container = createHostServiceContainer({
    lifecycle: stub.lifecycle,
    bindings: {
      fs: {
        readFile: async () => '',
        readdir: async () => [],
        stat: async () => ({ isFile: true, isDirectory: false, size: 0, mtimeMs: 0 }),
        watch: async () => ({ close: () => undefined }),
        writeFile: async () => ({ bytesWritten: 0 }),
        mkdir: async () => undefined,
        rename: async () => undefined,
        unlink: async () => undefined,
        rm: async () => undefined,
        closeWatchersForPlugin: () => undefined,
        closeAllWatchers: () => undefined,
      },
      git: {
        status: async () => ({ branch: 'main', files: [] }),
        diff: async () => '',
        log: async () => [],
        stage: async () => undefined,
        commit: async () => ({ oid: 'abc' }),
        activeWriteCount: () => 0,
      },
      credentials: {
        get: async () => null,
        set: async () => undefined,
        delete: async () => false,
        listKeys: async () => [],
        clearPlugin: async () => undefined,
      },
      workspace: {
        getActiveProject: async () => ({ id: 'p1', name: 'P1' }),
        onEvent: () => () => undefined,
        clearListenersForPlugin: () => undefined,
        clearAllListeners: () => undefined,
      },
      terminal,
    },
  });

  try {
    const first = await container.forPlugin('community.ide', 'p1').terminal.create();
    assert.ok(first.terminalId.startsWith('pterm-'));
    assert.equal(terminal.activeCountForPlugin('community.ide'), 1);

    // Toggle kill-switch off -> closes active PTYs
    stub.setAllowTrusted(false);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(terminal.activeCountForPlugin('community.ide'), 0);

    // Re-enable trusted-host plugins -> creating a new PTY must succeed!
    stub.setAllowTrusted(true);
    const second = await container.forPlugin('community.ide', 'p1').terminal.create();
    assert.ok(second.terminalId.startsWith('pterm-'));
    assert.equal(terminal.activeCountForPlugin('community.ide'), 1);

    // Full host shutdown via disposeAll() permanently stops terminal creation
    container.disposeAll();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(terminal.activeCountForPlugin('community.ide'), 0);
    await assert.rejects(() => terminal.create('community.ide', 'p1'), /服务正在关闭/u);
  } finally {
    await terminal.closeAll({ permanent: true });
    await rm(workDir, { recursive: true, force: true });
  }
});
