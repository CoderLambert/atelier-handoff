/**
 * @file 验证同项目委派、回信、预算和所有者控制。
 * @implementation 隔离 SQLite、真实队列、执行槽、权限及引擎路由，仅替换模型传输。
 * @updated 2027-01-01T02:55:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { backupWorkspaceDatabase } from '#server/db/maintenance/workspace-backup.js';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import { AgentProfiles } from '#server/infra/agent/profiles.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { ProjectExtensions } from '#server/infra/skills/extensions.js';
import { SkillInheritance } from '#server/infra/skills/inheritance.js';
import { createAdvisorService } from '#server/modules/advisors/index.js';
import { DevelopmentWorktrees } from '#server/modules/git/index.js';
import { WorktreeLeaseManager } from '#server/modules/git/worktree/lease-manager.js';
import { createSkillScope } from '#server/modules/skills/index.js';
import { createMessageRuntime } from '#server/runtime/message-runtime.js';
import {
  AgentRunner,
  MessageQueue,
  createExecutionSlots,
  type Runner,
} from '#server/modules/runs/index.js';
import { createCollaboration } from '#server/modules/runs/collaboration/index.js';
import type { CollaborationCall } from '#server/modules/runs/collaboration/types.js';
import { emptyDraft, now, type Run } from '#shared/types.js';

const pid = randomUUID();
const scope = { kind: 'workspace', projectId: pid, worktreeId: null } as const;
function request(targetSessionId = 'codex') {
  return {
    targetSessionId,
    messageId: randomUUID(),
    summary: 'Review this file',
    filePaths: ['review.ts'],
    deadline: new Date(Date.now() + 60_000).toISOString(),
  };
}
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-collaboration-'));
  const path = join(root, 'project');
  mkdirSync(path);
  writeFileSync(join(path, 'review.ts'), 'private file contents');
  const store = new Store(join(root, 'data'));
  const permissions = new PermissionService(store, 2000);
  const files = new FileRecords(store);
  const queue = new MessageQueue(store);
  const leases = new WorktreeLeaseManager();
  const execution = createExecutionSlots({
    store,
    directory: () => path,
    assertUnlocked: (p) => leases.assertUnlocked(p),
    hasPending: (id) => queue.hasPending(id),
    usingForkSource: () => false,
  });
  const extensions = new ProjectExtensions(store, false);
  const agents = new AgentProfiles(store, extensions);
  const inheritance = new SkillInheritance(store.skillInheritance);
  const worktrees = new DevelopmentWorktrees(store, store.directory, {
    inUse: execution.directoryInUse,
    closeDirectory: async () => {},
    released: () => {},
  });
  const skills = createSkillScope({
    store,
    worktrees,
    agents,
    extensions,
    inheritance,
    nativeExecution: false,
  });
  const starts: Run[] = [];
  const stops: string[] = [];
  let done: (status: 'completed' | 'failed') => void = () => {};
  const end = {
    promise: new Promise<'completed' | 'failed'>((resolve) => {
      done = resolve;
    }),
    resolve: done,
  };
  const driver = new AgentRunner(
    store,
    permissions,
    files,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      codex: async ({ binding }) => ({
        binding: { ...binding, nativeSessionId: 'native-codex' },
        capabilities: { resume: true, steer: false, approvals: false, mcp: [] },
        reply: () => false,
        close: async () => {},
        async *run(runId, _input, signal) {
          const turn = {
            sessionId: binding.sessionId,
            generation: binding.generation,
            turnId: 'turn',
            runId,
          };
          yield { ...turn, seq: 1, payload: { type: 'started' } };
          const status = await Promise.race([
            end.promise,
            new Promise<'stopped'>((resolve) => {
              if (signal.aborted) resolve('stopped');
              else signal.addEventListener('abort', () => resolve('stopped'), { once: true });
            }),
          ]);
          yield { ...turn, seq: 2, payload: { type: 'finished', status } };
        },
      }),
    },
  );
  function finish(id: string, status: Run['status']) {
    const { sessionId } = store.update('runs', id, { status, endedAt: now() });
    store.event(id, sessionId, 'run.finished', { status });
  }
  const runner: Runner = {
    start(run, ...args) {
      starts.push(run);
      if (run.sessionId === 'codex') return driver.start(run, ...args);
      store.update('runs', run.id, { status: 'running', startedAt: now() });
      store.event(run.id, run.sessionId, 'run.status_changed', { status: 'running' });
    },
    stop(id) {
      stops.push(id);
      if (store.get('runs', id).sessionId === 'codex') driver.stop(id);
      else finish(id, 'stopped');
    },
    shutdown: () => driver.shutdown(),
  };
  const config = {
    gateway: 'http://127.0.0.1:1',
    model: 'fixture-model',
    maxTurns: 5,
    limitExecution: true,
    timeoutMs: 30000,
  };
  const runtime = createMessageRuntime({
    store,
    worktrees,
    files,
    agents,
    extensions,
    inheritance,
    skills,
    advisors: createAdvisorService(),
    browserAccess: { read: () => ({ enabled: false, available: false, revision: null }) },
    runner,
    gateway: {
      effectiveConfig: () => config,
      connection: async () => ({ available: true, message: 'ok' }),
      magpie: undefined,
      requireMagpieEnabled: () => {},
      resolveModelCapabilities: async () => ({}),
      resolveContextWindow: async () => ({ autoCompactWindow: 200000, source: 'default' }),
    },
    messageQueue: queue,
    execution,
    nativeExecution: false,
    hasRunnerFactory: true,
    isSessionDeleting: () => false,
    isShuttingDown: () => false,
    wakeQueue: () => {},
  });
  const disabled = new Set<string>();
  const service = createCollaboration({
    store,
    worktrees: {
      directory: (s, scope) => worktrees.directory(s, scope),
      assertUnlocked: (p) => leases.assertUnlocked(p),
    },
    execution,
    messageQueue: queue,
    runner,
    createRun: runtime.createRun,
    authorize: ({ peer }) => !disabled.has(peer.sessionId),
  });
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await service.close();
    await runner.shutdown();
    runtime.queueScheduler.detachRunnerEvents();
    await runtime.queueScheduler.waitForDrain();
    store.close();
  }
  t.after(async () => {
    try {
      await close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  for (const id of [pid, 'outsider'])
    store.put('projects', {
      id,
      path: id === pid ? path : join(root, id),
      available: true,
      name: id,
      branch: '',
      createdAt: now(),
    });
  for (const id of ['parent', 'codex', 'legacy', 'other', 'outsider']) {
    const projectId = id === 'outsider' ? id : pid;
    store.put('sessions', {
      id,
      projectId,
      title: id,
      status: 'active',
      sdkSessionId: id === 'legacy' ? 'legacy-thread' : null,
      draft: { ...emptyDraft(), mode: 'edit', text: 'do not replace' },
      createdAt: now(),
      updatedAt: now(),
    });
    store.projectSessionRefs.attach(projectId, id, now());
  }
  assert.ok(
    store.interop.createBinding({
      sessionId: 'codex',
      engine: 'codex',
      scope,
      nativeSessionId: null,
      generation: 0,
    }),
  );
  function active(sessionId: string) {
    return store.put('runs', {
      id: randomUUID(),
      sessionId,
      projectId: pid,
      runScope: scope,
      workspacePath: path,
      mode: 'edit',
      approvalMode: 'automatic',
      status: 'running',
      createdAt: now(),
      startedAt: now(),
      endedAt: null,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      prompt: 'private prompt',
      config,
    });
  }
  const parent = active('parent');
  function caller(
    run = parent,
    decision: 'allow' | 'deny' = 'allow',
    before = () => {},
  ): CollaborationCall {
    const toolCallId = randomUUID();
    const binding = store.interop.binding(run.sessionId);
    const identity = {
      runId: run.id,
      sessionId: run.sessionId,
      actor: { kind: 'main' },
      scope,
      engine: binding?.engine ?? 'claude',
      generation: binding?.generation ?? 0,
    };
    return {
      resolve: () => identity,
      toolCallId,
      signal: new AbortController().signal,
      async approve(operation, signal) {
        store.put('tools', {
          id: toolCallId,
          runId: run.id,
          sessionId: run.sessionId,
          name: 'agent',
          inputSummary: '{}',
          status: 'running',
          output: '',
          startedAt: now(),
          endedAt: null,
        });
        const result = permissions.request(run, path, operation, signal);
        await Promise.resolve();
        const pending = store.repos.permissions
          .listPending()
          .find((p) => p.toolCallId === toolCallId);
        assert.ok(pending);
        before();
        await permissions.decide(pending.id, decision, pending.version);
        return result;
      },
    };
  }
  return {
    service,
    runtime,
    store,
    active,
    caller,
    disabled,
    parent,
    finish,
    starts,
    stops,
    leases,
    path,
    queue,
    end,
    close,
  };
}
test('atomic delegation uses one external generation, returns explicit replies and preserves the desktop draft', async (t) => {
  const { service, store, caller, end, starts } = fixture(t);
  const input = request();
  const task = await service.delegate(caller(), input);
  const { taskId } = task;
  assert.equal(task.status, 'running');
  assert.equal(store.interop.binding('codex')?.generation, 1);
  assert.equal((await service.delegate(caller(), input)).taskId, taskId);
  assert.equal(starts.length, 1);
  const child = starts[0];
  assert.ok(child);
  assert.equal(child.mode, 'readonly');
  assert.equal(child.memoryDisabled, true);
  assert.equal(child.approvalMode, undefined);
  assert.doesNotMatch(child.prompt, /private prompt|private file contents/);
  assert.match(child.prompt, /review.ts/);
  assert.equal(store.get('sessions', 'codex').draft.text, 'do not replace');
  const reply = {
    taskId,
    replyTo: input.messageId,
    messageId: randomUUID(),
    summary: 'explicit reply',
  };
  await service.send(caller(child), reply);
  assert.equal((await service.send(caller(child), reply)).duplicate, true);
  await assert.rejects(service.send(caller(child), { ...reply, summary: 'changed' }));
  const delivery = await service.result(caller(), { taskId });
  assert.deepEqual(
    delivery.messages.map((m) => m.envelope.summary),
    ['explicit reply'],
  );
  const follow = {
    taskId,
    messageId: randomUUID(),
    replyTo: reply.messageId,
    summary: 'follow up',
  };
  await service.send(caller(), follow);
  assert.equal(
    (await service.result(caller(child), { taskId })).messages.at(-1)?.envelope.summary,
    'follow up',
  );
  assert.equal(starts.length, 1);
  end.resolve('completed');
  assert.equal((await service.wait(caller(), { taskId, timeoutMs: 2000 })).status, 'completed');
  assert.equal((await service.result(caller(), { taskId })).resultRef, reply.messageId);
});
test('which sessions can be disclosed and which allocations survive independent approval', async (t) => {
  const { service, caller, store, starts, disabled, parent } = fixture(t);
  disabled.add('legacy');
  assert.deepEqual(
    service
      .list(caller())
      .map((s) => s.sessionId)
      .sort(),
    ['codex', 'other'],
  );
  for (const target of ['legacy', 'parent', 'outsider'])
    await assert.rejects(service.delegate(caller(), request(target)));
  const input = request();
  for (const actor of [{ kind: 'unknown' }, { kind: 'subagent', subagentId: 'child' }]) {
    await assert.rejects(
      service.delegate(
        {
          ...caller(),
          resolve: () => ({
            sessionId: parent.sessionId,
            runId: parent.id,
            engine: 'claude',
            scope,
            generation: 0,
            actor,
          }),
        },
        input,
      ),
    );
  }
  await assert.rejects(service.delegate(caller(), { ...input, actor: { kind: 'main' } }));
  await assert.rejects(
    service.delegate(caller(), { ...input, requestedTools: ['terminal_input'] }),
  );
  await assert.rejects(service.delegate(caller(), { ...input, deadline: '2099-01-01T00:00:00Z' }), {
    code: 'COLLABORATION_BUDGET',
  });
  await assert.rejects(service.delegate(caller(), { ...input, summary: 'token:secret-fixture' }));
  await assert.rejects(service.delegate(caller(), { ...input, filePaths: ['../secret'] }));
  assert.equal(store.list('permissions').length, 0);
  await assert.rejects(service.delegate(caller(parent, 'deny'), input), {
    code: 'PERMISSION_DENIED',
  });
  await assert.rejects(
    service.delegate(
      caller(parent, 'allow', () => disabled.add('codex')),
      input,
    ),
  );
  assert.equal(starts.length, 0);
  assert.equal(store.interop.binding('parent'), undefined);
  assert.equal(store.interop.binding('codex')?.generation, 0);
});

test('cross-worktree file references, changed bindings and unrelated artifacts are rejected', async (t) => {
  const { service, caller, store, parent, starts } = fixture(t);
  const id = randomUUID();
  store.gitWorktrees.saveWorktree({
    id,
    projectId: pid,
    repositoryId: 'repo',
    mode: 'linked',
    branch: 'review',
    directoryIdentity: null,
    adminIdentity: null,
    snapshotId: null,
    snapshotDigest: null,
    retained: null,
    rebuildable: [],
  });
  store.gitWorktrees.bind('legacy', id);
  await assert.rejects(service.delegate(caller(), request('legacy')), {
    code: 'COLLABORATION_DENIED',
  });
  const artifact = store.put('artifacts', {
    id: randomUUID(),
    projectId: pid,
    sessionId: 'other',
    runId: parent.id,
    name: 'private',
    mime: 'text/plain',
    size: 1,
    fingerprint: 'fingerprint',
    availability: 'available',
    createdAt: now(),
  });
  await assert.rejects(service.delegate(caller(), { ...request(), artifactIds: [artifact.id] }));
  await assert.rejects(
    service.delegate(
      caller(parent, 'allow', () => {
        store.interop.advanceBinding('codex', 0);
      }),
      request(),
    ),
  );
  assert.equal(starts.length, 0);
  assert.equal(store.interop.binding('codex')?.generation, 1);
});

test('legacy Claude preserves native identity and cannot take a different session thread or a stale generation', async (t) => {
  const { service, caller, store, starts, finish } = fixture(t);
  const task = await service.delegate(caller(), request('legacy'));
  const child = starts[0];
  assert.ok(child);
  const db = store.interop;
  assert.equal(db.binding('legacy')?.nativeSessionId, 'legacy-thread');
  assert.equal(db.binding('legacy')?.generation, 1);
  store.update('sessions', 'legacy', { sdkSessionId: 'rotated-thread' });
  assert.equal(db.syncClaudeBinding('legacy', 0), false);
  assert.equal(db.attachThread('legacy', 1, 'rotated-thread'), false);
  assert.equal(db.syncClaudeBinding('legacy', 1), true);
  store.update('sessions', 'parent', { sdkSessionId: 'rotated-thread' });
  assert.equal(db.syncClaudeBinding('parent', 0), false);
  assert.equal(db.binding('parent')?.nativeSessionId, null);
  store.update('sessions', 'parent', { sdkSessionId: null });
  finish(child.id, 'failed');
  assert.equal(service.status(caller(), { taskId: task.taskId }).status, 'failed');
});

test('real user queue has priority and drains only user input, without claiming the busy target', async (t) => {
  const { service, caller, active, starts, finish, runtime, queue } = fixture(t);
  const running = active('legacy');
  const result = await runtime.createRun('legacy', {
    text: 'ordinary user work',
    idempotencyKey: randomUUID(),
  });
  assert.ok(result.queuedMessage);
  assert.ok(queue.hasPending('legacy'));
  await assert.rejects(service.delegate(caller(), request('legacy')), {
    code: 'COLLABORATION_BUSY',
  });
  finish(running.id, 'completed');
  await runtime.queueScheduler.waitForDrain();
  assert.equal(queue.hasPending('legacy'), false);
  assert.deepEqual(
    starts.map((r) => r.prompt),
    ['ordinary user work'],
  );
});

test('a queued directory lease delays dispatch, refuses to wait under the lease and never replays a cancelled task', async (t) => {
  const { service, caller, path, leases, starts } = fixture(t);
  const task = await leases.runExclusive('repo', path, async () => {
    const { taskId, status } = await service.delegate(caller(), request('legacy'));
    assert.equal(status, 'queued');
    assert.equal(starts.length, 0);
    await assert.rejects(service.wait(caller(), { taskId, timeoutMs: 10 }), {
      code: 'GIT_DIRECTORY_BUSY',
    });
    const queued = await service.delegate(caller(), request('other'));
    assert.equal(service.cancel(caller(), { taskId: queued.taskId }).status, 'cancelled');
    return { taskId };
  });
  await t.waitFor(() => assert.equal(service.status(caller(), task).status, 'running'));
  assert.deepEqual(
    starts.map((r) => r.sessionId),
    ['legacy'],
  );
  const timeout = await service.wait(caller(), { ...task, timeoutMs: 10 });
  assert.ok(timeout.timedOut);
  assert.equal(timeout.status, 'running');
  assert.equal(service.cancel(caller(), task).status, 'cancelled');
  assert.equal(service.cancel(caller(), task).status, 'cancelled');
});

test('the child cannot delegate, wait on its parent, spoof replies or stop unrelated runs', async (t) => {
  const { service, caller, starts, stops, active, parent, finish, store } = fixture(t);
  const { taskId } = await service.delegate(caller(), request('legacy'));
  const child = starts[0];
  assert.ok(child);
  const other = active('other');
  await assert.rejects(service.delegate(caller(child), request('parent')));
  await assert.rejects(service.wait(caller(child), { taskId }));
  await assert.rejects(
    service.send(caller(child), {
      taskId,
      replyTo: 'missing',
      messageId: 'one',
      summary: 'unbound',
    }),
  );
  assert.throws(() => service.cancel(caller(other), { taskId }));
  assert.throws(() => service.cancel(caller(child), { taskId }));
  const waiting = new AbortController();
  const wait = service.wait({ ...caller(), signal: waiting.signal }, { taskId });
  waiting.abort();
  await assert.rejects(wait, { name: 'AbortError' });
  assert.deepEqual(stops, []);
  finish(parent.id, 'stopped');
  assert.deepEqual(stops, [child.id]);
  assert.equal(store.get('runs', other.id).status, 'running');
  const [stopped] = store.interop.listDelegations({
    projectId: pid,
    targetSessionId: 'legacy',
    status: 'cancelled',
  });
  assert.equal(stopped?.owner.taskId, taskId);
  finish(child.id, 'completed');
  assert.ok(stopped);
  assert.equal(store.interop.delegation(stopped.owner)?.status, 'cancelled');
});

test('interrupted active tasks retain explicit evidence after recovery and never enter the ordinary queue', async (t) => {
  const { service, caller, store, starts } = fixture(t);
  const input = request('legacy');
  const { taskId } = await service.delegate(caller(), input);
  const root = join(store.directory, 'snapshot');
  mkdirSync(root);
  await backupWorkspaceDatabase(
    join(store.directory, 'atelier.sqlite'),
    join(root, 'atelier.sqlite'),
    LATEST_SCHEMA_VERSION,
  );
  const recovered = new Store(root);
  try {
    recovered.recover();
    recovered.recover();
    const [record] = recovered.interop.listDelegations({
      projectId: pid,
      targetSessionId: 'legacy',
      status: 'uncertain',
    });
    assert.ok(record);
    assert.equal(record.owner.taskId, taskId);
    assert.deepEqual(
      recovered.interop.inbox(record.owner, 'legacy')[0]?.envelope.filePaths,
      input.filePaths,
    );
    assert.equal(recovered.interop.claimDelegation(record.owner), undefined);
    assert.deepEqual(new MessageQueue(recovered).heads(), []);
    assert.equal(starts.length, 1);
  } finally {
    recovered.close();
  }
});
test('a public task ID cannot make an ordinary run cancellable by another session', async (t) => {
  const { service, caller, runtime, leases, path, stops, store } = fixture(t);
  const { taskId } = await leases.runExclusive('repo', path, () =>
    service.delegate(caller(), request('legacy')),
  );
  const ordinary = await runtime.createRun('legacy', {
    text: 'ordinary user work',
    idempotencyKey: taskId,
  });
  assert.ok(ordinary.run);
  assert.equal(service.cancel(caller(), { taskId }).status, 'cancelled');
  assert.deepEqual(stops, []);
  assert.equal(store.get('runs', ordinary.run.id).status, 'running');
});

test('approved content and sender identity are checked again while opening the receiver', async (t) => {
  const { service, caller, leases, path, disabled, starts } = fixture(t);
  const { taskId } = await leases.runExclusive('repo', path, () =>
    service.delegate(caller(), request('legacy')),
  );
  disabled.add('legacy');
  await t.waitFor(() => {
    disabled.delete('legacy');
    try {
      assert.equal(service.status(caller(), { taskId }).status, 'failed');
    } finally {
      disabled.add('legacy');
    }
  });
  assert.equal(starts.length, 0);
});

test('the run budget is counted across completed and failed work and deadlines stop only their owner', async (t) => {
  const { service, caller, stops, starts, finish } = fixture(t);
  const { taskId } = await service.delegate(caller(), {
    ...request('legacy'),
    deadline: new Date(Date.now() + 500).toISOString(),
  });
  await t.waitFor(() => assert.equal(service.status(caller(), { taskId }).status, 'cancelled'));
  assert.equal(stops.length, 1);
  for (let i = 0; i < 3; i++) {
    await service.delegate(caller(), request('legacy'));
    const child = starts.at(-1);
    assert.ok(child);
    finish(child.id, i === 0 ? 'failed' : 'completed');
  }
  await assert.rejects(service.delegate(caller(), request('other')), {
    code: 'COLLABORATION_BUDGET',
  });
  assert.equal(starts.length, 4);
});
test('Codex delegates to legacy Claude, explicit artifact reply reaches only the owner, late generations are fenced', async (t) => {
  const { service, caller, store, starts, finish, active } = fixture(t);
  const source = active('codex');
  const input = request('legacy');
  const { taskId } = await service.delegate(caller(source), input);
  const child = starts[0];
  assert.ok(child);
  const artifact = store.put('artifacts', {
    id: randomUUID(),
    projectId: pid,
    sessionId: 'legacy',
    runId: child.id,
    name: 'unshared-name',
    mime: 'text/plain',
    size: 1,
    fingerprint: 'fixture',
    availability: 'available',
    createdAt: now(),
  });
  await service.send(caller(child), {
    taskId,
    replyTo: input.messageId,
    messageId: 'review',
    summary: 'done',
    artifactIds: [artifact.id],
  });
  const result = await service.result(caller(source), { taskId });
  assert.deepEqual(result.messages[0]?.envelope.artifactIds, [artifact.id]);
  assert.doesNotMatch(JSON.stringify(result), /unshared-name/);
  assert.deepEqual(
    (await service.result(caller(source), { taskId, after: result.messages.at(-1)?.seq })).messages,
    [],
  );
  assert.ok(store.interop.advanceBinding('legacy', 1));
  finish(child.id, 'completed');
  assert.throws(() => service.status(caller(source), { taskId }), { code: 'COLLABORATION_DENIED' });
  assert.equal(
    store.interop.listDelegations({
      projectId: pid,
      targetSessionId: 'legacy',
      status: 'completed',
    }).length,
    0,
  );
  assert.ok(
    store
      .runHistory(source.id)
      .events.some((e) => e.type === 'delegation.changed' && e.payload.phase === 'late'),
  );
});

test('an ordinary user turn cannot retarget approved work while a lease is held', async (t) => {
  const { service, caller, store, starts, path, leases } = fixture(t);
  const { taskId } = await leases.runExclusive('repo', path, async () => {
    const requestTask = await service.delegate(caller(), request('legacy'));
    store.update('sessions', 'legacy', { sdkSessionId: 'another-thread' });
    return requestTask;
  });
  await t.waitFor(() => assert.equal(service.status(caller(), { taskId }).status, 'failed'));
  assert.equal(starts.length, 0);
});
