/**
 * @file 复核多引擎运行中断后的授权边界与可恢复性。
 * @implementation 注入崩溃、审批变更、迟到回执和无响应 CLI，恢复隔离备份后用 Claude SDK 和回环模型验证续聊。
 * @updated 2027-01-01T09:58:22+08:00
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
import {
  backupWorkspaceDatabase,
  assertQuickCheckIntegrity,
} from '#server/db/maintenance/workspace-backup.js';
import { openWorkbenchDatabase } from '#server/db/connection.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { createCodexAuthority } from '#server/modules/runs/engines/codex/authority.js';
import { ownerSchema } from '#server/modules/sessions/interop/types.js';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import { createInteropRuntime } from '#server/runtime/interop/service.js';
import { emptyDraft, now, type Run, type RunEvent } from '#shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';
import { fixture } from './fixtures/dispatch.js';

function tempRoot(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-ia20-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('SIGKILL closes unclaimed work, fences uncertain effects and preserves completed receipts across restarts', async (t) => {
  const root = tempRoot(t);
  const child = spawnSync(
    process.execPath,
    ['--import', 'tsx', fileURLToPath(new URL('./faults/crash.ts', import.meta.url)), root],
    {
      timeout: 20000,
      encoding: 'utf8',
      env: { HOME: root, ATELIER_DATA_DIR: root, PATH: process.env.PATH },
    },
  );
  assert.equal(child.signal, 'SIGKILL', child.stderr);
  for (let attempt = 0; attempt < 2; attempt++) {
    const store = await Store.openRuntime(root);
    try {
      store.recover();
      store.assertForeignKeyIntegrity();
      assert.equal(store.get('runs', 'source').status, 'interrupted');
      const [approval] = store.list('permissions');
      assert.ok(approval);
      assert.equal(approval.status, 'canceled');
      assert.equal(store.get('tools', approval.toolCallId).status, 'canceled');
      await assert.rejects(
        new PermissionService(store).decide(approval.id, 'allow', approval.version),
        { code: 'PERMISSION_EXPIRED' },
      );
      const db = store.interop;
      const records = db.sourceHistory('project', 'parent');
      assert.deepEqual(Object.fromEntries(records.map(({ task }) => [task.taskId, task.status])), {
        queued: 'cancelled',
        accepted: 'uncertain',
        running: 'uncertain',
        completed: 'completed',
      });
      for (const { task, envelopes } of records) {
        const owner = ownerSchema.strip().parse(task);
        const request = envelopes[0];
        assert.ok(request);
        assert.equal(envelopes.length, 1);
        if (task.taskId === 'queued') assert.equal(task.cancelReason, 'interrupted');
        if (task.taskId === 'completed') assert.equal(task.resultRef, 'saved');
        assert.equal(db.claimDelegation(owner), undefined);
        assert.equal(db.startDelegation(owner), false);
        assert.equal(db.finishDelegation(owner, { status: 'completed', resultRef: 'late' }), false);
        assert.equal(
          db.sendMessage(owner, task.targetSessionId, {
            ...request,
            from: request.to,
            to: request.from,
            messageId: 'late',
            replyTo: request.messageId,
          }),
          'rejected',
        );
        assert.deepEqual(db.delegation(owner), task);
        assert.equal(
          store.runReceipts.find(task.targetSessionId + ':delegation:' + task.taskId),
          undefined,
        );
      }
      assert.equal(db.recoverInterrupted(), 0);
      assert.equal(store.list('runs').length, 1);
    } finally {
      store.close();
    }
  }
});

test('identical terminal text cannot transfer approval across ambiguous items, Enter flags, targets or threads', () => {
  const authority = createCodexAuthority();
  const turn = authority.begin('thread', 'turn');
  const name = 'terminal_input';
  const action = { type: 'text', value: 'printf sample', appendEnter: false };
  const args = { terminalId: 'target', actions: [action] };
  const original = {
    type: 'mcpToolCall',
    server: 'atelier',
    id: 'item',
    status: 'inProgress',
    tool: name,
    arguments: args,
  };
  const request = {
    serverName: 'atelier',
    _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: name, tool_params: args },
  };
  const call = {
    name,
    arguments: args,
    _meta: {
      sessionId: 'thread',
      threadId: 'thread',
      callId: 'item',
      'x-codex-turn-metadata': { session_id: 'thread', thread_id: 'thread', turn_id: 'turn' },
    },
  };
  turn.started(original);
  turn.started({ ...original, id: 'second' });
  assert.equal(turn.request('ambiguous', request), undefined);
  turn.finished('second');
  assert.equal(turn.request('approved', request), 'item');
  turn.resolve('approved', true);
  assert.equal(
    authority.claim({
      ...call,
      arguments: { ...args, actions: [{ ...action, appendEnter: true }] },
    }),
    false,
  );
  assert.equal(authority.claim({ ...call, arguments: { ...args, terminalId: 'other' } }), false);
  assert.equal(authority.claim({ ...call, _meta: { ...call._meta, sessionId: 'other' } }), false);
  assert.equal(authority.claim(call), true);
  assert.equal(authority.claim(call), false);
  turn.close();
  const next = authority.begin('thread', 'next');
  next.started(original);
  turn.resolve('approved', true);
  assert.equal(authority.claim(call), false);
  next.close();
});

const write = { requestId: 'call', name: 'change', arguments: { text: 'sample' } };

test('a persisted approval cannot be transferred to another session, package, grant or permission mode', async (t) => {
  for (const change of ['session', 'upgrade', 'revoked', 'readonly']) {
    const f = await fixture(t);
    const pending = f.dispatch.call(write);
    const allow = await f.pending();
    f.store.events.once('event', (event: RunEvent) => {
      assert.equal(event.type, 'permission.resolved');
      assert.equal(f.store.list('permissions')[0]?.status, 'allowed');
      if (change === 'session') f.connection.sessionId = 'another';
      if (change === 'upgrade') f.granted.revision = 'v2';
      if (change === 'revoked') f.granted.active = false;
      if (change === 'readonly') f.store.update('runs', 'r', { mode: 'readonly' });
    });
    await allow('allow');
    const receipt = await pending;
    assert.equal(receipt.status, 'denied', change);
    assert.deepEqual(await f.dispatch.call(write), receipt);
    assert.deepEqual(f.finished, ['denied']);
    assert.equal(f.effects.length, 0, change);
  }
});

test('a changed argument cannot reuse an approval and a disconnected write cannot overwrite the next run', async (t) => {
  const f = await fixture(t, { handlerApproval: true });
  let resolveLater: ((result: string) => void) | undefined;
  f.response.work = () =>
    new Promise<string>((resolve) => {
      resolveLater = resolve;
    });
  const pending = f.dispatch.call(write);
  const allow = await f.pending();
  await allow('allow');
  await tick();
  assert.ok(resolveLater);
  assert.equal(
    (await f.dispatch.call({ ...write, arguments: { text: 'other' } })).status,
    'denied',
  );
  assert.equal(f.effects.length, 1);
  const replay = f.dispatch.call(write);
  f.dispatch.close();
  const receipt = await pending;
  assert.equal(receipt.status, 'unknown');
  assert.deepEqual(await replay, receipt);
  assert.equal(f.effects[0]?.signal.aborted, true);
  const before = f.store.get('tools', receipt.toolCallId);
  f.connection.generation++;
  f.connection.runId = 'next';
  resolveLater('late-result-marker');
  await tick();
  assert.equal((await f.dispatch.call(write)).status, 'denied');
  assert.equal(f.effects.length, 1);
  assert.equal(f.store.list('permissions').length, 1);
  assert.deepEqual(f.finished, ['unknown']);
  assert.deepEqual(f.store.get('tools', receipt.toolCallId), before);
  assert.equal(f.events.filter((event) => event.includes('tool.late')).length, 1);
  assert.doesNotMatch(JSON.stringify([f.events, before]), /late-result-marker/);
});

test(
  'a v39 snapshot restores an unbound Claude session, with two SDK turns and a restart against loopback',
  { timeout: 45000 },
  async (t) => {
    const root = tempRoot(t);
    const previous = process.env;
    process.env = { HOME: root, PATH: previous.PATH, LANG: 'C.UTF-8' };
    t.after(() => {
      process.env = previous;
    });
    const project = join(root, 'project');
    const data = join(root, 'data');
    const restored = join(root, 'restored');
    for (const dir of [project, data, restored]) mkdirSync(dir, { mode: 0o700 });
    const legacy = openWorkbenchDatabase(join(data, 'atelier.sqlite'));
    try {
      legacy.configurePragmas();
      for (const m of legacy.migrations) if (m.version <= 39) legacy.writeTransaction(m.apply);
      legacy.repos.documents.put('projects', {
        id: 'project',
        path: project,
        name: 'before',
        available: true,
        branch: '',
        createdAt: now(),
      });
      legacy.repos.documents.put('sessions', {
        id: 'legacy',
        projectId: 'project',
        title: 'legacy',
        status: 'active',
        sdkSessionId: null,
        draft: emptyDraft(),
        createdAt: now(),
        updatedAt: now(),
      });
    } finally {
      legacy.db.close();
    }
    const live = await Store.openRuntime(data);
    try {
      live.update('projects', 'project', { name: 'after' });
    } finally {
      live.close();
    }
    const snapshots = readdirSync(data).filter((name) =>
      name.startsWith('before-v' + LATEST_SCHEMA_VERSION + '-'),
    );
    assert.equal(snapshots.length, 1);
    const snapshot = join(data, snapshots[0] ?? '', 'atelier.sqlite');
    assert.equal(
      await backupWorkspaceDatabase(
        snapshot,
        join(restored, 'atelier.sqlite'),
        LATEST_SCHEMA_VERSION,
      ),
      39,
    );

    let requests = 0;
    const server = createServer((req, res) => {
      req.resume();
      sendModelReply(res, 'gpt-fixture', 'confirmed-' + ++requests);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    let thread: string | null = null;
    for (const turn of [1, 2]) {
      const store = await Store.openRuntime(restored);
      const runner = new AgentRunner(store, new PermissionService(store), new FileRecords(store));
      try {
        store.recover();
        assertQuickCheckIntegrity(store.db);
        store.assertForeignKeyIntegrity();
        assert.equal(store.get('projects', 'project').name, 'before');
        assert.equal(store.interop.binding('legacy'), undefined);
        const run: Run = store.put('runs', {
          id: 'turn-' + turn,
          sessionId: 'legacy',
          projectId: 'project',
          mode: 'readonly',
          status: 'queued',
          prompt: 'fixture-' + turn,
          createdAt: now(),
          startedAt: null,
          endedAt: null,
          reason: null,
          error: null,
          retryOf: null,
          contextPaths: [],
          attachmentIds: [],
          plan: [],
          usage: null,
          config: {
            gateway: 'http://127.0.0.1:' + address.port,
            model: 'gpt-fixture',
            maxTurns: 3,
            limitExecution: true,
            timeoutMs: 15000,
          },
        });
        await runner.start(run, run.prompt);
        assert.equal(store.get('runs', run.id).status, 'completed');
        assert.equal(
          store.list('messages').find((m) => m.runId === run.id && m.role === 'assistant')?.text,
          'confirmed-' + turn,
        );
        const current = store.get('sessions', 'legacy').sdkSessionId;
        assert.ok(current);
        if (thread) assert.equal(current, thread);
        thread = current;
        const initialized = store
          .runHistory(run.id)
          .events.find((e) => e.type === 'sdk.initialized');
        assert.equal(initialized?.payload.resumed, turn === 2);
      } finally {
        await runner.shutdown();
        store.close();
      }
    }
    assert.equal(requests, 2);
    const untouched = new Store(data);
    try {
      assert.equal(untouched.get('projects', 'project').name, 'after');
      assert.equal(untouched.get('sessions', 'legacy').sdkSessionId, null);
      assert.equal(untouched.list('messages').length, 0);
    } finally {
      untouched.close();
    }
  },
);

test(
  'per-engine shutdown rejects incompatible versions and reaps silent processes that ignore SIGTERM',
  { skip: process.platform !== 'linux' || process.arch !== 'x64', timeout: 25000 },
  async (t) => {
    const root = tempRoot(t);
    const previous = process.env;
    t.after(() => {
      process.env = previous;
    });
    const source = readFileSync(new URL('./faults/unresponsive.ts', import.meta.url), 'utf8');
    for (const engine of ['acp', 'codex'] as const) {
      for (const scenario of ['old', 'silent']) {
        const home = join(root, engine + '-' + scenario);
        mkdirSync(home, { mode: 0o700 });
        const executable = join(home, scenario + '.ts');
        writeFileSync(executable, '#!' + process.execPath + '\n' + source, { mode: 0o700 });
        process.env = {
          HOME: engine === 'acp' ? root : home,
          PATH: '/usr/bin:/bin',
          ['ATELIER_' + engine.toUpperCase() + '_BIN']: executable,
          ['ATELIER_' + engine.toUpperCase() + '_HOME']:
            engine === 'acp' ? home : join(home, 'profile'),
        };
        if (engine === 'codex') mkdirSync(join(home, 'profile'), { mode: 0o700 });
        const runtime = createInteropRuntime(true);
        const signal = new AbortController().signal;
        try {
          assert.deepEqual(Object.keys(runtime.factories), [engine]);
          const inspect = () => runtime.inspect(root, signal, true, true);
          const inspectAcp = () => runtime.inspectAcp(signal, true);
          const off = await (engine === 'acp' ? inspect() : inspectAcp());
          assert.equal(off.reason, 'disabled');
          assert.deepEqual(off.tools, []);
          if (engine === 'codex' && !process.getBuiltinModule('node:ffi')) {
            assert.equal((await inspect()).reason, 'interop_peer_unavailable');
            continue;
          }
          const pending = engine === 'acp' ? inspectAcp() : inspect();
          if (scenario === 'silent') {
            await t.waitFor(() => assert.ok(readFileSync(join(home, 'pid'), 'utf8')), {
              timeout: 5000,
            });
            await Promise.all([runtime.close(), runtime.close()]);
          }
          const unavailable = await pending;
          assert.equal(unavailable.available, false);
          assert.deepEqual(unavailable.tools, []);
          assert.deepEqual(unavailable.models, []);
          assert.equal(
            unavailable.reason,
            scenario === 'old'
              ? 'unsupported_version'
              : engine === 'acp'
                ? 'aborted'
                : 'engine_unavailable',
          );
        } finally {
          await runtime.close();
        }
        const pid = Number(readFileSync(join(home, 'pid'), 'utf8'));
        assert.ok(Number.isSafeInteger(pid) && pid > 1);
        assert.equal(readFileSync(join(home, 'term'), 'utf8'), 'received');
        assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      }
    }
  },
);
