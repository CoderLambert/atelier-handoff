/**
 * @file 验证 Codex 宿主的会话授权、单次调用与真实 CLI 受控工具。
 * @implementation 使用临时数据、独立引擎配置与回环模型验证真实 CLI；PTY 的隔离 HOME 预置 zsh 配置以跳过首启向导。
 * @updated 2027-01-02T15:30:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCodexAuthority } from '#server/modules/runs/engines/codex/authority.js';

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import {
  interopCreateSchema,
  interopCreatedSchema,
  interopEngineSchema,
  interopTargetSchema,
  interopEnginesSchema,
} from '#shared/sessions/interop/http.js';
import {
  terminalCapabilitiesSchema,
  terminalServerFrameSchema,
  terminalTicketResponseSchema,
} from '#shared/terminal.js';
import { createApp } from '#server/app.js';
import { until } from '../fixtures/terminal-process-double.js';
import { installProjectPlugin } from './fixtures/project-plugin.js';
import { localResponses, ownedBridge } from '../../scripts/linux/interop/fixtures.mjs';

test('HTTP samples describe a single project target across creation and dispatch', async () => {
  const fixture = z
    .object({
      create: interopCreateSchema,
      created: interopCreatedSchema,
      inspect: interopEnginesSchema,
    })
    .parse(
      JSON.parse(
        await readFile(new URL('../../scripts/linux/interop/http.json', import.meta.url), 'utf8'),
      ),
    );
  const target = fixture.created.target;
  assert.equal(interopTargetSchema.safeParse({ ...target, generation: -1 }).success, false);
  assert.equal(
    interopTargetSchema.safeParse({ ...target, scope: { kind: 'workspace_free' } }).success,
    false,
  );
  const engine = fixture.inspect.engines.find((item) => item.engine === target.engine);
  assert.ok(engine?.available);
  assert.equal(
    interopEngineSchema.safeParse({ ...engine, nativePolicy: 'unrestricted' }).success,
    false,
  );
  assert.equal(fixture.create.projectId, fixture.created.target.scope.projectId);
  assert.deepEqual(fixture.inspect.target, { ...fixture.created.target, generation: 1 });
});

test('session creation never accepts a caller-provided identity, workspace path or automatic tier', () => {
  const value = { projectId: 'p', engine: 'codex', model: 'gpt-5.4' };
  assert.deepEqual(interopCreateSchema.parse(value), value);
  for (const extra of [
    { actor: 'main' },
    { profileId: 'x' },
    { cwd: '/tmp' },
    { sessionId: 'other' },
    { permissionTier: 'trusted' },
    { engine: 'other' },
  ])
    assert.equal(interopCreateSchema.safeParse({ ...value, ...extra }).success, false);
});

test('only one active main-thread item with the exact arguments and a native approval can be claimed', () => {
  const auth = createCodexAuthority();
  const args = { terminalId: 'A' };
  const name = 'terminal_snapshot';
  const item = {
    type: 'mcpToolCall',
    id: 'C',
    server: 'atelier',
    tool: name,
    arguments: args,
    status: 'inProgress',
  };
  const _meta = {
    callId: 'C',
    threadId: 'T',
    sessionId: 'T',
    'x-codex-turn-metadata': { session_id: 'T', thread_id: 'T', turn_id: 'U' },
  };
  const approval = {
    serverName: 'atelier',
    _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: name, tool_params: args },
  };
  const call = { name, arguments: args, _meta };
  const turn = auth.begin('T', 'U');
  assert.equal(auth.claim(call), false);
  turn.started(item);
  assert.equal(auth.claim(call), false);
  assert.equal(turn.request('R', approval), 'C');
  assert.equal(auth.claim(call), false);
  turn.resolve('R', true);
  assert.equal(auth.claim({ ...call, arguments: { terminalId: 'B' } }), false);
  assert.equal(auth.claim({ ...call, _meta: { ..._meta, threadId: 'child' } }), false);
  assert.equal(
    auth.claim({
      ...call,
      _meta: {
        ..._meta,
        'x-codex-turn-metadata': { ..._meta['x-codex-turn-metadata'], turn_id: 'prior' },
      },
    }),
    false,
  );
  assert.equal(auth.claim(call), true);
  assert.equal(auth.claim(call), false);
  turn.finished('C');
  assert.throws(() => turn.started(item));
  turn.close();
  assert.equal(auth.claim(call), false);
});

async function runtime(root: string) {
  const pairing = randomUUID();
  const app = await createApp({
    root,
    data: join(root, 'data'),
    nativeExecution: true,
    desktopPairing: pairing,
    permissionTtlMs: 10000,
  });
  const sockets: WebSocket[] = [];
  async function close() {
    for (const socket of sockets) socket.terminate();
    await app.close();
  }
  try {
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const origin = 'http://127.0.0.1:' + address.port;
    const headers: Record<string, string> = {
      Origin: origin,
      'Content-Type': 'application/json',
      [desktopPairingHeader]: pairing,
    };
    async function request(path: string, body?: object, expected?: number, method?: 'PATCH') {
      const response = await fetch(origin + '/api/' + path, {
        headers,
        method: method ?? (body ? 'POST' : 'GET'),
        body: JSON.stringify(body),
      });
      const result: unknown = await response.json();
      assert.ok(
        expected ? response.status === expected : response.ok,
        path + ' ' + response.status + ' ' + JSON.stringify(result).slice(0, 500),
      );
      return result;
    }
    headers['x-atelier-token'] = z
      .object({ csrfToken: z.string() })
      .parse(await request('bootstrap')).csrfToken;
    async function terminal(sessionId: string) {
      const terminalId = randomUUID();
      const { runtimeId } = terminalCapabilitiesSchema.parse(
        await request('terminals/capabilities'),
      );
      const path = 'sessions/' + sessionId + '/terminals';
      await request(path, {
        runtimeId,
        terminalId,
        expectedWorkspaceId: null,
        cols: 120,
        rows: 24,
      });
      const ticket = terminalTicketResponseSchema.parse(
        await request(path + '/' + terminalId + '/attach-ticket', { runtimeId }),
      );
      const socket = new WebSocket(
        origin.replace('http:', 'ws:') + ticket.streamPath,
        [ticket.protocol, 'ticket.' + ticket.ticket],
        { origin },
      );
      sockets.push(socket);
      let ready = false;
      let output = '';
      socket.on('message', (raw) => {
        const frame = terminalServerFrameSchema.parse(JSON.parse(raw.toString()));
        if (frame.type === 'snapshot' || frame.type === 'output') {
          if (frame.type === 'output') output += frame.data;
          socket.send(
            JSON.stringify({
              type: frame.type === 'snapshot' ? 'ready' : 'outputAck',
              attachmentId: frame.attachmentId,
              seq: frame.seq,
            }),
          );
        }
        if (frame.type === 'readyAccepted') ready = frame.writable;
      });
      await once(socket, 'open');
      await until(() => ready && output.length > 0);
      return { terminalId, output: () => output };
    }
    async function send(sessionId: string, text: string, permissionTier = 'readonly') {
      const response = await request('sessions/' + sessionId + '/messages', {
        text,
        idempotencyKey: randomUUID(),
        permissionTier,
      });
      return z.object({ run: z.object({ id: z.uuid() }) }).parse(response).run.id;
    }
    async function settle(runId: string) {
      const approvals: string[] = [];
      const { store } = app;
      const current = () => store.get('runs', runId);
      while (!current().endedAt) {
        await until(
          () =>
            Boolean(current().endedAt || store.repos.permissions.listPendingByRun(runId).length),
          22000,
        );
        const permission = store.repos.permissions.listPendingByRun(runId)[0];
        if (!permission) continue;
        const { id, kind, version, command } = permission;
        const decision =
          kind === 'command' && command?.includes('blocked-marker') ? 'deny' : 'allow';
        approvals.push(kind + ' ' + decision);
        await request('permissions/' + id + '/decision', { decision, version });
      }
      const run = current();
      assert.equal(
        run.status,
        'completed',
        JSON.stringify({ status: run.status, error: run.error, reason: run.reason, approvals }),
      );
      return approvals;
    }
    return { app, request, close, terminal, send, settle };
  } catch (error) {
    await close();
    throw error;
  }
}

test('paired runtime with no binary reports missing CLI and preserves Claude membership', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-no-cli-'));
  const previous = { ...process.env };
  try {
    process.env = {
      HOME: root,
      PATH: '/usr/bin:/bin',
      SHELL: '/bin/bash',
      ATELIER_CODEX_BIN: join(root, 'missing'),
      ATELIER_CODEX_HOME: root,
      CODEX_HOME: root,
    };
    const f = await runtime(root);
    try {
      const directory = join(root, 'project');
      await mkdir(directory);
      const {
        project: { id: projectId },
      } = z
        .object({ project: z.object({ id: z.uuid() }) })
        .parse(await f.request('projects', { path: directory }));
      const { target } = interopCreatedSchema.parse(
        await f.request('interop/sessions', { projectId, engine: 'claude' }),
      );
      const { engines, target: legacy } = interopEnginesSchema.parse(
        await f.request(
          'interop/engines?projectId=' + projectId + '&sessionId=' + target.sessionId,
        ),
      );
      assert.deepEqual(legacy, target);
      assert.equal(
        engines.find((e) => e.engine === 'codex')?.reason,
        process.getBuiltinModule('node:ffi') ? 'missing_cli' : 'interop_peer_unavailable',
      );
      await f.request('interop/sessions', { projectId, engine: 'codex' }, 409);
      assert.equal(f.app.store.list('sessions').length, 1);
    } finally {
      await f.close();
    }
  } finally {
    process.env = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test(
  'real isolated Codex through HTTP, native approval, TS7 and two attached PTYs, resume and cancellation',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 90000 },
  async (t) => {
    const executable = process.env.ATELIER_TEST_CODEX_BIN;
    assert.ok(executable?.startsWith('/'));
    const root = await mkdtemp(join(tmpdir(), 'atelier-host-'));
    const previous = { ...process.env };
    const local = await localResponses();
    let f: Awaited<ReturnType<typeof runtime>> | undefined;
    try {
      const home = join(root, 'home');
      const profile = join(root, 'codex');
      const project = join(root, 'project');
      await Promise.all([home, profile, project].map((path) => mkdir(path)));
      await writeFile(join(home, '.zshrc'), '# isolated test home\n', 'utf8');
      process.env = {
        HOME: home,
        SHELL: '/bin/bash',
        PATH: '/usr/bin:/bin',
        ATELIER_CODEX_BIN: executable,
        ATELIER_CODEX_HOME: profile,
      };
      const config = join(profile, 'config.toml');
      await writeFile(join(project, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}');
      await writeFile(join(project, 'file.ts'), 'export const broken: number = "oops";');
      f = await runtime(root);
      const {
        project: { id: projectId },
      } = z
        .object({ project: z.object({ id: z.uuid() }) })
        .parse(await f.request('projects', { path: project }));
      await f.request('editor-extensions/settings', {
        extensionId: 'lsp.typescript',
        scope: 'project',
        projectId,
        patch: { engine: 'ts7-native' },
      });
      const engines = 'interop/engines?projectId=' + projectId;
      async function inspect() {
        assert.ok(f);
        const entry = interopEnginesSchema
          .parse(await f.request(engines))
          .engines.find((e) => e.engine === 'codex');
        assert.ok(entry);
        return entry;
      }
      assert.equal((await inspect()).reason, 'login_required');
      const conflict =
        local.config + '[mcp_servers.atelier]\nenabled=false\ncommand="/bin/false"\n';
      await writeFile(config, conflict);
      assert.equal((await inspect()).reason, 'mcp_conflict');
      assert.equal(await readFile(config, 'utf8'), conflict);
      const other = local.config + '[mcp_servers.other]\ncommand="/bin/false"\n';
      await writeFile(config, other);
      assert.equal((await inspect()).reason, 'unsupported_profile');
      await writeFile(config, other + 'enabled=false\n');
      assert.equal((await inspect()).available, true);
      await writeFile(config, local.config);
      const codex = await inspect();
      assert.ok(codex.available, JSON.stringify(codex));
      assert.deepEqual(codex.approvalModes, ['readonly', 'approval']);
      assert.ok(codex.tools.includes('terminal_input'));
      const create = { engine: 'codex', projectId, model: codex.models[0], draftId: randomUUID() };
      const { target } = interopCreatedSchema.parse(await f.request('interop/sessions', create));
      assert.deepEqual(
        interopCreatedSchema.parse(await f.request('interop/sessions', create)).target,
        target,
      );
      const { sessionId } = target;
      const snapshot = z
        .object({ session: z.looseObject({ engine: z.literal('codex') }) })
        .parse(await f.request('sessions/' + sessionId));
      assert.ok(
        !Object.hasOwn(snapshot.session, 'profileId') &&
          !Object.hasOwn(snapshot.session, 'nativeSessionId'),
      );
      await f.request(
        'sessions/' + sessionId + '/messages',
        { text: 'bad', idempotencyKey: randomUUID(), permissionTier: 'trusted' },
        409,
      );
      const a = await f.terminal(sessionId);
      const b = await f.terminal(sessionId);
      const snap = { name: 'terminal_snapshot', args: { terminalId: a.terminalId } };
      const input = (value: string) => ({
        name: 'terminal_input',
        args: {
          terminalId: a.terminalId,
          actions: [{ type: 'text', value, appendEnter: true }],
          settleMs: 250,
        },
      });
      local.steps.push(
        { name: 'lsp_diagnostics', args: { path: 'file.ts', waitMs: 8000 } },
        snap,
        input('printf "result=%s\\n" "$((700+43))"'),
        snap,
        input('touch blocked-marker'),
        {
          native: true,
          name: 'exec_command',
          args: {
            cmd: 'touch forbidden',
            sandbox_permissions: 'require_escalated',
            justification: 'deny',
          },
        },
        { text: 'done' },
      );
      const first = await f.send(sessionId, 'test', 'approval');
      const approvals = await f.settle(first);
      const tools = f.app.store.repos.tools.listByRun(first);
      t.diagnostic(
        JSON.stringify({
          approvals,
          tools: tools.map((t) => [t.name, t.status, t.output.slice(0, 72)]),
        }),
      );
      assert.ok(
        tools.some((t) => t.name === 'mcp__atelier__lsp_diagnostics' && t.output.includes('2322')),
      );
      assert.ok(local.requests.some((r) => r.includes('2322')));
      assert.ok(!tools.some((tool) => tool.name === 'commandExecution'));
      assert.deepEqual(approvals, [
        'mcp allow',
        'mcp allow',
        'mcp allow',
        'command allow',
        'mcp allow',
        'mcp allow',
        'command deny',
      ]);
      assert.ok(
        tools.some(
          (t) =>
            t.name === 'mcp__atelier__lsp_diagnostics' && t.output.includes('"freshness":"fresh"'),
        ),
      );
      assert.ok(local.requests.some((r) => r.includes('result=743')));
      assert.match(a.output(), /result=743/);
      assert.doesNotMatch(a.output(), /blocked-marker/);
      assert.doesNotMatch(b.output(), /result=743|blocked-marker/);
      assert.equal(existsSync(join(project, 'blocked-marker')), false);
      assert.equal(existsSync(join(project, 'forbidden')), false);
      const binding = f.app.store.interop.binding(sessionId);
      assert.ok(binding?.nativeSessionId);
      await f.close();
      f = await runtime(root);
      local.steps.push({ text: 'resumed' });
      const second = await f.send(sessionId, 'resume');
      await f.settle(second);
      const restored = f.app.store.interop.binding(sessionId);
      assert.equal(restored?.nativeSessionId, binding.nativeSessionId);
      assert.equal(restored?.generation, 2);
      assert.ok(
        f.app.store.list('messages').some((m) => m.runId === second && m.text === 'resumed'),
      );
      local.steps.push({ hold: true }, { hold: true }, { hold: true });
      const count = local.requests.length;
      const last = await f.send(sessionId, 'cancel', 'approval');
      const app = f.app;
      await until(
        () => local.requests.length > count || !!app.store.get('runs', last).endedAt,
        12000,
      );
      const bridge = ownedBridge();
      await f.request('runs/' + last + '/permission-mode', { approvalMode: 'auto_edits' }, 403);
      await f.request('runs/' + last + '/permission-mode', { approvalMode: null });
      const inserted = {
        text: 'steer test',
        idempotencyKey: randomUUID(),
        permissionTier: 'approval',
      };
      const endpoint = 'sessions/' + sessionId;
      const queuedReply = z.object({
        queuedMessage: z.object({ id: z.uuid(), insertion: z.string().optional() }),
      });
      const queued = queuedReply.parse(
        await f.request(endpoint + '/messages', inserted),
      ).queuedMessage;
      await f.request(
        endpoint + '/message-queue/permission-mode',
        { approvalMode: 'auto_edits' },
        403,
      );
      await f.request(endpoint + '/message-queue/permission-mode', { approvalMode: null });
      assert.equal(queued.insertion, 'live');
      const insertPath = endpoint + '/message-queue/' + queued.id + '/insert';
      const action = { runId: last, mode: 'live' };
      await f.request(insertPath, action);
      assert.equal(app.store.get('messages', queued.id).text, inserted.text);
      const late = queuedReply.parse(
        await f.request(endpoint + '/messages', {
          ...inserted,
          text: 'late steer',
          idempotencyKey: randomUUID(),
        }),
      ).queuedMessage;
      const insert = app.runner.insert?.bind(app.runner);
      assert.ok(insert);
      app.runner.insert = async (id, message) =>
        insert(id, {
          ...message,
          dispatched() {
            message.dispatched();
            queueMicrotask(() => app.runner.stop(id));
          },
        });
      const latePath = endpoint + '/message-queue/' + late.id + '/insert';
      await f.request(latePath, action, 409);
      app.runner.insert = insert;
      await until(() => !!app.store.get('runs', last).endedAt, 12000);
      assert.equal(
        app.store.get('runs', last).status,
        'stopped',
        JSON.stringify({
          requests: local.requests.length,
          reason: app.store.get('runs', last).reason,
          delivery: app.store.repos.messageQueue.findPending(sessionId, late.id)?.delivery,
        }),
      );
      await f.request(insertPath, action);
      assert.equal(app.store.list('messages').filter((m) => m.text === inserted.text).length, 1);
      assert.equal(app.store.repos.messageQueue.listHeads().length, 0);
      assert.equal(
        app.store.repos.messageQueue.findPending(sessionId, late.id)?.delivery,
        'unknown',
      );
      await f.request(latePath, action, 409);
      assert.ok(!app.store.repos.messages.existsInRun(late.id, last));
      await until(bridge.closed, 5000);
      t.diagnostic(JSON.stringify({ cancelled: bridge, receipt: 'unknown', resent: false }));
      local.steps.length = 0;
      const before = local.requests.length;
      local.steps.push({ hold: true });
      const next = interopCreatedSchema.parse(
        await f.request('interop/sessions', { ...create, draftId: randomUUID() }),
      );
      const disconnected = await f.send(next.target.sessionId, 'disconnect');
      await until(
        () => local.requests.length > before || !!app.store.get('runs', disconnected).endedAt,
        12000,
      );
      const lost = ownedBridge();
      process.kill(lost.proxy, 'SIGTERM');
      await until(() => !!app.store.get('runs', disconnected).endedAt, 12000);
      await until(lost.closed, 5000);
      const status = app.store.get('runs', disconnected).status;
      assert.equal(status, 'interrupted');
      assert.equal(app.store.repos.messageQueue.listHeads().length, 0);
      assert.equal(
        app.store.repos.messageQueue.findPending(sessionId, late.id)?.delivery,
        'unknown',
      );
      t.diagnostic(JSON.stringify({ disconnected: lost, status }));
      assert.equal(await readFile(config, 'utf8'), local.config);
    } finally {
      try {
        await f?.close();
      } finally {
        local.close();
        process.env = previous;
        await rm(root, { recursive: true, force: true });
      }
    }
  },
);

test(
  'Codex invokes a granted project Worker once and cannot replay a grant after project revocation',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 50000 },
  async (t) => {
    const executable = process.env.ATELIER_TEST_CODEX_BIN;
    assert.ok(executable?.startsWith('/'));
    const root = await mkdtemp(join(tmpdir(), 'atelier-worker-'));
    const local = await localResponses();
    const previous = process.env;
    t.after(async () => {
      process.env = previous;
      local.close();
      await rm(root, { recursive: true, force: true });
    });
    const home = join(root, 'home'),
      profile = join(root, 'codex'),
      project = join(root, 'project');
    await Promise.all([home, profile, project].map((path) => mkdir(path)));
    await writeFile(join(profile, 'config.toml'), local.config);
    process.env = {
      HOME: home,
      PATH: '/usr/bin:/bin',
      SHELL: '/bin/bash',
      ATELIER_CODEX_BIN: executable,
      ATELIER_CODEX_HOME: profile,
      ATELIER_CODEX_PLUGINS: '1',
      ATELIER_ENABLE_LOCAL_PLUGINS: '1',
    };
    const f = await runtime(root);
    try {
      const {
        project: { id: projectId },
      } = z
        .object({ project: z.object({ id: z.uuid() }) })
        .parse(await f.request('projects', { path: project }));
      const pluginId = await installProjectPlugin(root, f.request);
      const {
        target: { sessionId },
      } = interopCreatedSchema.parse(
        await f.request('interop/sessions', { projectId, engine: 'codex' }),
      );
      const name = 'sample_read_status';
      local.steps.push(
        { name, args: { query: 'first' } },
        { name, args: { query: 'revoked' } },
        { text: 'ended' },
      );
      const runId = await f.send(sessionId, 'read status');
      const store = f.app.store;
      let approvals = 0;
      while (!store.get('runs', runId).endedAt) {
        await until(
          () =>
            !!store.get('runs', runId).endedAt ||
            store.repos.permissions.listPendingByRun(runId).length > 0,
          15000,
        );
        const permission = store.repos.permissions.listPendingByRun(runId)[0];
        if (!permission) continue;
        assert.equal(permission.kind, 'mcp');
        if (++approvals === 2)
          await f.request(
            'settings/plugins',
            { pluginId, projectId, enabled: false, confirm: true },
            undefined,
            'PATCH',
          );
        await f.request('permissions/' + permission.id + '/decision', {
          version: permission.version,
          decision: 'allow',
        });
      }
      const outputs = store.repos.tools
        .listByRun(runId)
        .filter((tool) => tool.name === 'mcp__atelier__' + name);
      t.diagnostic(
        JSON.stringify({
          approvals,
          status: store.get('runs', runId).status,
          outputs: outputs.map((tool) => [tool.status, tool.output.slice(0, 128)]),
        }),
      );
      assert.equal(approvals, 2);
      assert.equal(outputs.filter((tool) => tool.status === 'succeeded').length, 1);
      assert.ok(local.requests.some((request) => request.includes('worker-proof-1')));
      assert.ok(
        !local.requests.some(
          (request) =>
            request.includes('worker-proof-2') || request.includes('sample_reset_status'),
        ),
      );
      assert.equal(store.get('runs', runId).status, 'completed');
    } finally {
      await f.close();
    }
  },
);

test(
  'Codex changes native permissions on resume without changing the thread or host grants',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 60000 },
  async (t) => {
    const executable = process.env.ATELIER_TEST_CODEX_BIN;
    assert.ok(executable?.startsWith('/'));
    const root = await mkdtemp(join(tmpdir(), 'codex-access-'));
    const local = await localResponses();
    const previous = process.env;
    t.after(async () => {
      process.env = previous;
      local.close();
      await rm(root, { recursive: true, force: true });
    });
    const home = join(root, 'home'),
      profile = join(root, 'codex'),
      project = join(root, 'project');
    await Promise.all([home, profile, project].map((path) => mkdir(path)));
    await writeFile(join(profile, 'config.toml'), local.config);
    process.env = {
      HOME: home,
      SHELL: '/bin/bash',
      PATH: '/usr/bin:/bin',
      ATELIER_CODEX_BIN: executable,
      ATELIER_CODEX_HOME: profile,
    };
    const f = await runtime(root);
    try {
      const {
        project: { id: projectId },
      } = z
        .object({ project: z.object({ id: z.uuid() }) })
        .parse(await f.request('projects', { path: project }));
      const models = interopEnginesSchema
        .parse(await f.request('interop/engines?projectId=' + projectId))
        .engines.find((item) => item.engine === 'codex')?.codexModels;
      const model = models?.find((item) => item.efforts.includes('high'))?.model;
      assert.ok(model);
      const alternate = models?.find(
        (item) => item.model !== model && item.efforts.includes('medium'),
      )?.model;
      assert.ok(alternate);
      const {
        target: { sessionId },
      } = interopCreatedSchema.parse(
        await f.request('interop/sessions', { projectId, engine: 'codex', model }),
      );
      let threadId;
      for (const [index, codexAccess] of [
        'read-only',
        'auto',
        'full-access',
        'read-only',
      ].entries()) {
        const readonly = codexAccess === 'read-only';
        const marker = (readonly ? 'blocked-marker' : 'native-write') + index;
        const cmd = 'echo fixture > ' + marker;
        local.steps.push(
          {
            native: true,
            name: 'exec_command',
            args: {
              cmd,
              ...(readonly && {
                sandbox_permissions: 'require_escalated',
                justification: 'test user denial',
              }),
            },
          },
          { text: 'done' },
        );
        const next = local.requests.length;
        const {
          run: { id },
        } = z.object({ run: z.object({ id: z.uuid() }) }).parse(
          await f.request('sessions/' + sessionId + '/messages', {
            text: 'test ' + index,
            codexMode: index === 0 ? 'plan' : 'default',
            mode: readonly ? 'readonly' : 'edit',
            codexAccess,
            model: index % 2 ? alternate : model,
            codexEffort: index % 2 ? 'medium' : 'high',
            idempotencyKey: randomUUID(),
          }),
        );
        const approvals = await f.settle(id);
        assert.deepEqual(approvals, readonly ? ['command deny'] : []);
        assert.equal(existsSync(join(project, marker)), !readonly);
        const request = local.requests[next];
        assert.ok(request);
        const sent = z
          .object({ model: z.string(), reasoning: z.object({ effort: z.string() }) })
          .parse(JSON.parse(request));
        assert.equal(sent.model, index % 2 ? alternate : model);
        assert.equal(sent.reasoning.effort, index % 2 ? 'medium' : 'high');
        assert.match(request, /exec_command/);
        if (index === 0) assert.match(request, /Plan Mode/);
        if (index === 1) assert.match(request, /<collaboration_mode># Collaboration Mode: Default/);
        const bound = f.app.store.interop.binding(sessionId)?.nativeSessionId;
        assert.ok(bound);
        threadId ??= bound;
        assert.equal(bound, threadId);
      }
    } finally {
      await f.close();
    }
  },
);
