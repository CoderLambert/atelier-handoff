/**
 * @file 验证外部插件桥接通信、流式 WS 客户端、终端权限门控、命令校验与工作台终端桥接能力。
 * @implementation 覆盖 MessageChannel 沙箱桥接、外部插件存储与 Worker API、PluginStreamingWsClient 背压与中止、终端销毁作用域/错误映射、WorkbenchTerminalRunBus、findReusablePluginTerminal 与 workbenchPluginBridge 权限及卸载中止。
 * @updated 2027-01-02T00:22:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AtelierHostSDK, ExternalPluginPermission } from '@shared/plugins';
import type { TerminalRecord } from '@shared/terminal';
import { HostToastStore } from '@components/ui/toast-store';
import { terminalErrorMessage } from '@features/terminal/terminal-errors';
import { callExternalPluginWorker } from '@/use-query/plugins/use-call-plugin-worker';
import { fetchPluginStorageItem } from '@/use-query/plugins/use-plugin-storage-item';
import { putPluginStorageItem } from '@/use-query/plugins/use-put-plugin-storage';
import { resolveTerminalDisposeScopeFromPluginEvent } from '@/use-query/terminal/runtime-lifecycle';
import {
  createPluginBridgeSession,
  resolveExternalPluginAssetUrl,
} from '@/app/plugins/external/bridge-host';
import {
  findReusablePluginTerminal,
  WorkbenchTerminalRunBus,
} from '@/app/plugins/host-sdk/terminal-run-bus';
import { TrustedHostPluginLoader } from '@/app/plugins/host-sdk/trusted-loader';
import {
  sanitizeWorkbenchTerminalCommand,
  workbenchPluginBridge,
} from '@/app/plugins/host-sdk/workbench-bridge';
import { PluginStreamingWsClient, type MinimalWebSocket } from '@/app/plugins/host-sdk/ws-client';
import { createTrustedHostPlugin } from './host-helpers';

test('resolveTerminalDisposeScopeFromPluginEvent handles enabled:null inherit-disabled, replay guard, and byProject overrides', () => {
  const makeEvent = (id: number, payload: Record<string, unknown>) => ({
    id,
    runId: 'r1',
    sessionId: '',
    type: 'settings.plugins.updated',
    at: '2026-12-17T15:00:00.000Z',
    payload,
  });

  // Replay guard ignores events at or below minLiveEventId.
  assert.equal(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(5, {
        pluginId: 'atelier.terminal',
        enabled: false,
        projectId: null,
        preferences: { version: 1, global: { 'atelier.terminal': false }, byProject: {} },
      }),
      5,
    ),
    null,
  );

  // Project reset (enabled: null) when global is disabled -> disposes that project's terminals.
  assert.deepEqual(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(6, {
        pluginId: 'atelier.terminal',
        enabled: null,
        projectId: 'proj-a',
        preferences: { version: 1, global: { 'atelier.terminal': false }, byProject: {} },
      }),
      5,
    ),
    { projectId: 'proj-a' },
  );

  // Project reset (enabled: null) when global is enabled -> stays enabled, no dispose.
  assert.equal(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(7, {
        pluginId: 'atelier.terminal',
        enabled: null,
        projectId: 'proj-a',
        preferences: { version: 1, global: { 'atelier.terminal': true }, byProject: {} },
      }),
      5,
    ),
    null,
  );

  // Global disable spares projects with explicit byProject override enabled.
  assert.deepEqual(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(8, {
        pluginId: 'atelier.terminal',
        enabled: false,
        projectId: null,
        preferences: {
          version: 1,
          global: { 'atelier.terminal': false },
          byProject: {
            'proj-b': { 'atelier.terminal': true },
            'proj-c': { 'atelier.terminal': false },
          },
        },
      }),
      5,
    ),
    { excludeProjectIds: ['proj-b'] },
  );
});

test('terminalErrorMessage maps PLUGIN_DISABLED to a dedicated message', () => {
  const disabledMsg = terminalErrorMessage({ code: 'PLUGIN_DISABLED' });
  const genericMsg = terminalErrorMessage({ code: 'UNKNOWN_CODE' });
  assert.notEqual(disabledMsg, genericMsg);
  assert.ok(disabledMsg.length > 0);
});

test('T10: MessageChannel plugin bridge handles handshake, storage RPC, and host events without same-origin access', async () => {
  const memory = new Map<string, unknown>();
  let transferredPort: MessagePort | undefined;
  let initPayload: unknown;
  const fakeWindow = {
    postMessage(message: unknown, targetOrigin: string, transfer?: Transferable[]) {
      assert.equal(targetOrigin, '*');
      initPayload = message;
      transferredPort = transfer?.[0] as MessagePort | undefined;
    },
  } as unknown as Window;

  const session = createPluginBridgeSession({
    initialContext: {
      pluginId: 'acme.todo-kanban',
      projectId: 'proj-a',
      sessionId: 'sess-1',
      locale: 'zh-CN',
      theme: 'dark',
      cssVars: { '--background': '#000' },
    },
    handlers: {
      putStorage: async (scope, key, value) => {
        memory.set(`${scope}:${key}`, value);
        return {
          pluginId: 'acme.todo-kanban',
          scope,
          key,
          value,
          updatedAt: '2026-12-17T00:00:00Z',
        };
      },
      listStorage: async (scope) =>
        [...memory.entries()]
          .filter(([k]) => k.startsWith(`${scope}:`))
          .map(([k, value]) => ({ key: k.slice(scope.length + 1), value })),
    },
  });

  session.attach(fakeWindow);
  assert.ok(transferredPort);
  assert.equal((initPayload as { type: string }).type, 'atelier:plugin-init');

  const received: unknown[] = [];
  const waitMessage = () =>
    new Promise<unknown>((resolve) => {
      const handler = (ev: MessageEvent) => {
        transferredPort?.removeEventListener('message', handler);
        resolve(ev.data);
      };
      transferredPort?.addEventListener('message', handler);
    });
  transferredPort.start();

  const p1 = waitMessage();
  transferredPort.postMessage({
    kind: 'rpc-request',
    id: 'req-1',
    method: 'storage.put',
    params: { scope: 'project', key: 'todos:1', value: { title: 'Test card' } },
  });
  const res1 = (await p1) as { ok: boolean; id: string };
  assert.equal(res1.ok, true);
  assert.equal(res1.id, 'req-1');

  const p2 = waitMessage();
  session.pushEvent({
    kind: 'host-event',
    event: 'theme.changed',
    payload: { theme: 'light', cssVars: { '--background': '#fff' } },
  });
  const ev2 = (await p2) as { kind: string; event: string };
  assert.equal(ev2.kind, 'host-event');
  assert.equal(ev2.event, 'theme.changed');
  void received;

  transferredPort.close();
  session.dispose();

  const url = resolveExternalPluginAssetUrl({
    id: 'acme.todo-kanban',
    manifest: {
      id: 'acme.todo-kanban',
      name: 'Todo',
      description: 'Todo board',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
      contributes: {},
    },
    source: {
      kind: 'github',
      owner: 'acme',
      repo: 'todo-kanban',
      ref: 'main',
      subdir: '',
      commitSha: 'a'.repeat(40),
    },
    grantedPermissions: ['storage'],
    packageDigest: '',
    trustLevel: 'sandboxed',
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
  });
  assert.ok(url.startsWith(`/plugin-assets/acme.todo-kanban/${'a'.repeat(40)}/ui/index.html`));
});

test('T9/T10 regression: external plugin hooks send single-encoded JSON objects and exact-key GET via api()', async () => {
  const captured: Array<{ url: string; method: string; body: unknown }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    if (url.includes('/api/bootstrap')) {
      return new Response(JSON.stringify({ csrfToken: 'test-csrf-token' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const rawBody = typeof init?.body === 'string' ? init.body : undefined;
    const parsedBody = rawBody ? JSON.parse(rawBody) : undefined;
    captured.push({ url, method, body: parsedBody });

    if (url.includes('/worker/call')) {
      return new Response(JSON.stringify({ result: { pong: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (method === 'PUT') {
      return new Response(
        JSON.stringify({
          item: {
            pluginId: 'acme.todo',
            key: 'task:1',
            scope: 'global',
            value: { title: 'Test' },
            updatedAt: '2026-12-17T00:00:00Z',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        item: {
          pluginId: 'acme.todo',
          key: 'task:1',
          scope: 'global',
          value: { title: 'Test' },
          updatedAt: '2026-12-17T00:00:00Z',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    await putPluginStorageItem('acme.todo', 'global', 'task:1', { title: 'Test' });
    await callExternalPluginWorker('acme.todo', 'ping', { x: 1 }, 'proj-1');
    const item = await fetchPluginStorageItem('acme.todo', 'global', 'task:1');

    assert.equal(captured.length, 3);
    assert.equal(typeof captured[0]?.body, 'object');
    assert.deepEqual(captured[0]?.body, { scope: 'global', value: { title: 'Test' } });
    assert.equal(typeof captured[1]?.body, 'object');
    assert.deepEqual(captured[1]?.body, { method: 'ping', params: { x: 1 }, projectId: 'proj-1' });
    assert.ok(captured[2]?.url.includes('scope=global&key=task%3A1'));
    assert.equal(item?.key, 'task:1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('M3: PluginStreamingWsClient negotiates dual subprotocol ticket, sequences async onChunk stream.ack credits, and closes on plugin unload', async () => {
  const sentFrames: Record<string, unknown>[] = [];
  let requestedProtocols: string[] = [];
  let socketClosed = false;
  const messageListeners = new Set<(ev: { readonly data?: unknown }) => void>();

  const fakeSocket: MinimalWebSocket = {
    readyState: 1,
    send(raw: string) {
      const frame = JSON.parse(raw) as Record<string, unknown>;
      sentFrames.push(frame);
      if (frame.type === 'stream.open') {
        const streamId = String(frame.streamId);
        queueMicrotask(() => {
          for (const fn of messageListeners) {
            fn({ data: JSON.stringify({ type: 'stream.opened', streamId }) });
            fn({
              data: JSON.stringify({ type: 'stream.chunk', streamId, data: 'part-1', bytes: 6 }),
            });
            fn({
              data: JSON.stringify({ type: 'stream.chunk', streamId, data: 'part-2', bytes: 6 }),
            });
            fn({ data: JSON.stringify({ type: 'stream.end', streamId, result: { total: 2 } }) });
          }
        });
      }
    },
    close() {
      socketClosed = true;
    },
    addEventListener(
      type: string,
      listener: ((ev: { readonly data?: unknown }) => void) | (() => void),
    ) {
      if (type === 'message') {
        messageListeners.add(listener as (ev: { readonly data?: unknown }) => void);
      }
    },
  };

  const ticketHex = 'f'.repeat(64);
  const wsClient = new PluginStreamingWsClient({
    requestTicket: async (pluginId) => ({
      ticket: ticketHex,
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: `/api/plugins/${pluginId}/ws`,
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: (_url, protocols) => {
      requestedProtocols = protocols;
      queueMicrotask(() => {
        for (const fn of messageListeners) {
          fn({
            data: JSON.stringify({
              type: 'ready',
              pluginId: 'community.m3-stream',
              projectId: 'proj-1',
              windowBytes: 262144,
            }),
          });
        }
      });
      return fakeSocket;
    },
  });

  const order: string[] = [];
  let finishedResolve: (() => void) | undefined;
  const finished = new Promise<void>((resolve) => {
    finishedResolve = resolve;
  });

  const sub = await wsClient.openStream<string, { total: number }>(
    'community.m3-stream',
    'proj-1',
    'lsp.diagnostics',
    { file: 'src/index.ts' },
    {
      onOpened: () => order.push('opened'),
      onChunk: async (chunk) => {
        order.push(`chunk:${chunk}:start`);
        await new Promise((r) => setTimeout(r, 10));
        order.push(`chunk:${chunk}:done`);
      },
      onEnd: (res) => {
        order.push(`end:${res?.total ?? 0}`);
        finishedResolve?.();
      },
    },
  );

  await finished;
  assert.deepEqual(requestedProtocols, ['atelier.plugin.v1', `ticket.${ticketHex}`]);
  assert.deepEqual(order, [
    'opened',
    'chunk:part-1:start',
    'chunk:part-1:done',
    'chunk:part-2:start',
    'chunk:part-2:done',
    'end:2',
  ]);
  const acks = sentFrames.filter((f) => f.type === 'stream.ack');
  assert.equal(acks.length, 2);
  assert.equal(acks[0]?.bytes, 6);
  assert.equal(acks[1]?.bytes, 6);
  assert.ok(sub.streamId);

  wsClient.closePlugin('community.m3-stream');
  assert.equal(socketClosed, true);
});

test('M3 hardening: PluginStreamingWsClient aborts in-flight connect on closePlugin, stops queued onChunk after closePlugin, times out stalled ready, and HostToastStore filters activeDetail by tone', async () => {
  // 1. In-flight connect aborted by closePlugin()
  let resolveTicket:
    | ((v: {
        ticket: string;
        expiresAt: number;
        protocol: 'atelier.plugin.v1';
        wsPath: string;
      }) => void)
    | undefined;
  let socketsCreated = 0;
  const inflightClient = new PluginStreamingWsClient({
    requestTicket: () =>
      new Promise((resolve) => {
        resolveTicket = resolve;
      }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => {
      socketsCreated += 1;
      return {
        readyState: 1,
        send: () => undefined,
        close: () => undefined,
        addEventListener: () => undefined,
      };
    },
  });
  const pendingOpen = inflightClient.openStream('community.abort', 'proj-1', 'm', null, {
    onChunk: () => undefined,
  });
  inflightClient.closePlugin('community.abort');
  resolveTicket?.({
    ticket: 'e'.repeat(64),
    expiresAt: Date.now() + 30_000,
    protocol: 'atelier.plugin.v1',
    wsPath: '/api/plugins/community.abort/ws',
  });
  await assert.rejects(() => pendingOpen, /已卸载/u);
  assert.equal(socketsCreated, 0, 'Must not open socket after plugin unload during ticket fetch');

  // 2. Queued async onChunk does not run after closePlugin()
  const messageListeners = new Set<(ev: { readonly data?: unknown }) => void>();
  const delivered: string[] = [];
  let releaseChunk1: (() => void) | undefined;
  const queuedClient = new PluginStreamingWsClient({
    requestTicket: async () => ({
      ticket: 'd'.repeat(64),
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: '/api/plugins/community.q/ws',
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => {
      queueMicrotask(() => {
        for (const fn of messageListeners) {
          fn({
            data: JSON.stringify({
              type: 'ready',
              pluginId: 'community.q',
              projectId: 'proj-1',
              windowBytes: 262144,
            }),
          });
        }
      });
      return {
        readyState: 1,
        send: (raw: string) => {
          const parsed = JSON.parse(raw) as { type: string; streamId?: string };
          if (parsed.type === 'stream.open' && parsed.streamId) {
            queueMicrotask(() => {
              for (const fn of messageListeners) {
                fn({
                  data: JSON.stringify({
                    type: 'stream.chunk',
                    streamId: parsed.streamId,
                    data: 'c1',
                    bytes: 2,
                  }),
                });
                fn({
                  data: JSON.stringify({
                    type: 'stream.chunk',
                    streamId: parsed.streamId,
                    data: 'c2',
                    bytes: 2,
                  }),
                });
              }
            });
          }
        },
        close: () => undefined,
        addEventListener: (type, listener) => {
          if (type === 'message') {
            messageListeners.add(listener as (ev: { readonly data?: unknown }) => void);
          }
        },
      };
    },
  });

  await queuedClient.openStream<string>('community.q', 'proj-1', 'm', null, {
    onChunk: async (chunk) => {
      delivered.push(chunk);
      if (chunk === 'c1') {
        await new Promise<void>((resolve) => {
          releaseChunk1 = resolve;
        });
      }
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  queuedClient.closePlugin('community.q');
  releaseChunk1?.();
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(delivered, ['c1'], 'Queued c2 must not execute after closePlugin()');

  // 3. Stalled ready handshake times out cleanly
  let stalledClosed = false;
  const timeoutClient = new PluginStreamingWsClient({
    readyTimeoutMs: 25,
    requestTicket: async () => ({
      ticket: 'c'.repeat(64),
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: '/api/plugins/community.timeout/ws',
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => ({
      readyState: 1,
      send: () => undefined,
      close: () => {
        stalledClosed = true;
      },
      addEventListener: () => undefined,
    }),
  });
  await assert.rejects(
    () =>
      timeoutClient.openStream('community.timeout', 'proj-1', 'm', null, {
        onChunk: () => undefined,
      }),
    /超时/u,
  );
  assert.equal(stalledClosed, true);

  // 3b. closePlugin() immediately aborts an in-flight socket waiting for ready frame
  let inflightClosed = false;
  const abortClient = new PluginStreamingWsClient({
    readyTimeoutMs: 10_000,
    requestTicket: async () => ({
      ticket: 'd'.repeat(64),
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: '/api/plugins/community.abort/ws',
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => ({
      readyState: 1,
      send: () => undefined,
      close: () => {
        inflightClosed = true;
      },
      addEventListener: () => undefined,
    }),
  });
  const abortedPendingOpen = abortClient.openStream('community.abort', 'proj-1', 'm', null, {
    onChunk: () => undefined,
  });
  await new Promise((r) => setTimeout(r, 10));
  abortClient.closePlugin('community.abort');
  await assert.rejects(() => abortedPendingOpen, /取消建立流式连接/u);
  assert.equal(inflightClosed, true, 'closePlugin must immediately close in-flight socket');

  // 4. HostToastStore dismissByPlugin keepErrors filters activeDetail by tone
  const toastStore = new HostToastStore();
  toastStore.openDetail({
    message: 'Info detail',
    detail: 'details',
    tone: 'info',
    sourcePluginId: 'community.toast',
  });
  toastStore.dismissByPlugin('community.toast', { keepErrors: true });
  assert.equal(
    toastStore.getActiveDetail(),
    null,
    'Info detail modal should dismiss under keepErrors',
  );

  toastStore.openDetail({
    message: 'Error detail',
    detail: 'stack',
    tone: 'error',
    sourcePluginId: 'community.toast',
  });
  toastStore.dismissByPlugin('community.toast', { keepErrors: true });
  assert.equal(
    toastStore.getActiveDetail()?.message,
    'Error detail',
    'Error detail modal should survive keepErrors',
  );
});

test('sanitizeWorkbenchTerminalCommand rejects empty, multiline, NUL, and oversized commands', () => {
  assert.equal(sanitizeWorkbenchTerminalCommand('  npm run test  '), 'npm run test');
  assert.equal(sanitizeWorkbenchTerminalCommand('   '), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('echo hi\nrm -rf /'), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('echo hi\rls'), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('echo \0'), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('a'.repeat(5000)), null);
});

test('WorkbenchTerminalRunBus queues, dispatches by session/project, and honors AbortSignal', async () => {
  const bus = new WorkbenchTerminalRunBus();
  let notified = 0;
  const unsub = bus.subscribe(() => {
    notified += 1;
  });

  const promise = bus.enqueue({
    requestId: 'req-1',
    pluginId: 'community.task-runner',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    request: { command: 'npm test', title: 'test' },
  });
  assert.equal(notified, 1);
  assert.equal(bus.hasPendingForSession('sess-1', 'proj-1'), true);
  assert.equal(bus.takeNextForSession('sess-2', 'proj-1'), null);

  const taken = bus.takeNextForSession('sess-1', 'proj-1');
  assert.ok(taken);
  assert.equal(taken.request.command, 'npm test');
  taken.resolve({ ok: true, data: { terminalId: 'term-1', reused: false } });
  const result = await promise;
  assert.deepEqual(result, { ok: true, data: { terminalId: 'term-1', reused: false } });

  const controller = new AbortController();
  const abortedPromise = bus.enqueue({
    requestId: 'req-2',
    pluginId: 'community.task-runner',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    request: { command: 'npm run build' },
    signal: controller.signal,
  });
  controller.abort();
  const abortedResult = await abortedPromise;
  assert.deepEqual(abortedResult, { ok: false, reason: 'aborted' });
  assert.equal(bus.hasPendingForSession('sess-1', 'proj-1'), false);
  unsub();
});

test('WorkbenchTerminalRunBus timeout aborts in-flight consumer signal', async () => {
  const bus = new WorkbenchTerminalRunBus();
  const promise = bus.enqueue({
    requestId: 'req-timeout',
    pluginId: 'community.task-runner',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    request: { command: 'npm test' },
    timeoutMs: 15,
  });
  const taken = bus.takeNextForSession('sess-1', 'proj-1');
  assert.ok(taken);
  assert.equal(taken.signal.aborted, false);
  const result = await promise;
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'timeout');
  assert.equal(taken.signal.aborted, true);
});

test('findReusablePluginTerminal isolates user tabs, cross-plugin tabs, exited tabs, and cwdRelative', () => {
  const makeRec = (overrides: Partial<TerminalRecord>): TerminalRecord => ({
    runtimeId: '11111111-1111-4111-8111-111111111111',
    terminalId: '22222222-2222-4222-8222-222222222222',
    sessionId: '33333333-3333-4333-8333-333333333333',
    projectId: '44444444-4444-4444-8444-444444444444',
    workspaceId: null,
    initialCwd: '/repo',
    shellName: 'bash',
    cols: 80,
    rows: 24,
    state: 'running',
    createdAt: '2026-12-18T00:00:00.000Z',
    exitCode: null,
    exitSignal: null,
    ...overrides,
  });

  const userTab = makeRec({ terminalId: 't-user', title: 'dev' });
  const otherPluginTab = makeRec({
    terminalId: 't-other',
    title: 'dev',
    ownerPluginId: 'other.plugin',
  });
  const exitedTab = makeRec({
    terminalId: 't-exited',
    title: 'dev',
    ownerPluginId: 'p.a',
    state: 'exited',
  });
  const activeTab = makeRec({
    terminalId: 't-active',
    title: 'dev',
    ownerPluginId: 'p.a',
    state: 'running',
  });

  assert.equal(
    findReusablePluginTerminal([userTab, otherPluginTab, exitedTab], 'p.a', 'dev'),
    undefined,
  );
  assert.equal(
    findReusablePluginTerminal([userTab, otherPluginTab, exitedTab, activeTab], 'p.a', 'dev')
      ?.terminalId,
    't-active',
  );
  assert.equal(findReusablePluginTerminal([activeTab], 'p.a', 'dev', 'packages/sub'), undefined);
});

test('TrustedHostPluginLoader workbench API enforces frozen surface, terminal permission, and unload abort', async () => {
  const capturedSdks: Record<string, AtelierHostSDK> = {};
  let inFlightSignal: AbortSignal | undefined;
  const unregister = workbenchPluginBridge.register({
    getActiveSessionId: () => 'sess-1',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: () => ({ enabled: true, availability: 'available' }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async () => ({ ok: true, data: undefined }),
    runInTerminal: async (_pluginId, _req, signal) => {
      inFlightSignal = signal;
      return new Promise((resolve) => {
        signal?.addEventListener('abort', () => resolve({ ok: false, reason: 'aborted' }), {
          once: true,
        });
      });
    },
  });

  const loader = new TrustedHostPluginLoader({
    onRequestReload: () => {},
    importModule: async () => ({
      activate(sdk) {
        capturedSdks[sdk.pluginId] = sdk;
      },
    }),
  });

  const makeEntry = (id: string, perms: ExternalPluginPermission[]) =>
    createTrustedHostPlugin({
      id,
      permissions: perms,
      installedAt: '2026-12-18T00:00:00Z',
    });

  try {
    await loader.sync({
      allowTrustedHostPlugins: true,
      targets: [
        { plugin: makeEntry('community.no-perm', []), enabled: true },
        { plugin: makeEntry('community.with-perm', ['terminal']), enabled: true },
      ],
      activeProjectId: 'proj-1',
      isStreamingRun: false,
    });
    const noPermSdk = capturedSdks['community.no-perm'];
    const withPermSdk = capturedSdks['community.with-perm'];
    assert.ok(noPermSdk);
    assert.ok(withPermSdk);
    assert.ok(Object.isFrozen(noPermSdk.workbench));
    assert.ok(Object.isFrozen(noPermSdk.workbench.terminal));
    assert.equal(noPermSdk.workbench.terminal.isAvailable(), false);
    assert.equal(withPermSdk.workbench.terminal.isAvailable(), true);

    const denied = await noPermSdk.workbench.terminal.runInTab({ command: 'echo hi' });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.reason, 'permission-denied');

    const pendingRun = withPermSdk.workbench.terminal.runInTab({ command: 'npm run dev' });
    assert.ok(inFlightSignal);
    assert.equal(inFlightSignal.aborted, false);

    // Unload plugin -> aborts in-flight runInTab and marks SDK inert
    await loader.sync({
      allowTrustedHostPlugins: true,
      targets: [],
      activeProjectId: 'proj-1',
      isStreamingRun: false,
    });
    assert.equal(inFlightSignal.aborted, true);
    const abortedRun = await pendingRun;
    assert.deepEqual(abortedRun, { ok: false, reason: 'aborted' });
    assert.deepEqual(await withPermSdk.workbench.openPanel('atelier.terminal'), {
      ok: false,
      reason: 'aborted',
    });
  } finally {
    await loader.disposeAll();
    unregister();
  }
});
