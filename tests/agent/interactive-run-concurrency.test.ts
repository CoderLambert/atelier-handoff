/**
 * @file 验证主会话并发与非交互派发的准入边界。
 * @implementation 用独立 SQLite、回环 HTTP 和可控 Runner 保持活动运行，检查审批、停止、排队重放与调度保护。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createApp } from '#server/app.js';
import { WorktreeLeaseManager } from '#server/modules/git/worktree/lease-manager.js';
import { createExecutionSlots } from '#server/modules/runs/execution-slots.js';
import { now, type Run, type SendSessionMessageResult } from '#shared/types.js';

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-interactive-'));
  const path = join(root, 'project');
  await mkdir(path);
  const starts: Run[] = [];
  const pairing = randomUUID();
  const app = await createApp({
    root,
    data: join(root, 'data'),
    desktopPairing: pairing,
    runnerFactory: (store) => ({
      start(run) {
        if (run.prompt === 'fail startup') throw new Error('fixture startup failure');
        starts.push(store.update('runs', run.id, { status: 'running', startedAt: now() }));
      },
      stop(id) {
        const run = store.update('runs', id, { status: 'stopped', endedAt: now() });
        store.event(id, run.sessionId, 'run.finished', { status: 'stopped' });
      },
      async shutdown() {},
    }),
  });
  t.after(async () => {
    try {
      await app.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  app.store.setConfig({
    ...app.store.config(),
    gateway: 'http://127.0.0.1:1',
    managedGateway: false,
    model: 'fixture-model',
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const url = 'http://127.0.0.1:' + address.port + '/api';
  const headers = { 'x-atelier-desktop-pairing': pairing, 'content-type': 'application/json' };
  const boot: { csrfToken: string } = await (await fetch(url + '/bootstrap', { headers })).json();
  async function post<T>(route: string, body: unknown, status: number): Promise<T> {
    const response = await fetch(url + route, {
      method: 'POST',
      headers: { ...headers, 'x-atelier-token': boot.csrfToken },
      body: JSON.stringify(body),
    });
    const result: T = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  const { project } = await post<{ project: { id: string } }>('/projects', { path }, 201);
  const session = async () =>
    (await post<{ session: { id: string } }>('/sessions', { projectId: project.id }, 201)).session
      .id;
  const send = (id: string, text: string, key = randomUUID()) =>
    post<SendSessionMessageResult>(
      '/sessions/' + id + '/messages',
      { text, mode: 'edit', idempotencyKey: key },
      202,
    );
  const start = async (id: string, key = randomUUID()) => {
    const { run } = await send(id, 'hold', key);
    assert.ok(run);
    assert.equal(run.status, 'running');
    return run;
  };
  const stop = (run: Run) => post('/runs/' + run.id + '/stop', {}, 200);
  return { app, path, starts, post, project, session, send, start, stop };
}

test('seven ordinary sessions run together, keep approvals scoped and drain only the stopped session', async (t) => {
  const { app, path, starts, session, start, send, stop, post } = await fixture(t);
  const { store } = app;
  const first = await start(await session());
  const tool = store.put('tools', {
    id: randomUUID(),
    runId: first.id,
    sessionId: first.sessionId,
    name: 'Bash',
    inputSummary: '{}',
    status: 'running',
    output: '',
    startedAt: now(),
    endedAt: null,
  });

  const denied = assert.rejects(
    app.permissions.request(
      first,
      path,
      { toolCallId: tool.id, kind: 'command', command: 'echo test', reason: 'test' },
      AbortSignal.timeout(30_000),
    ),
    { code: 'PERMISSION_DENIED' },
  );
  await t.waitFor(() => assert.equal(store.repos.permissions.listPending().length, 1));
  const [permission] = store.repos.permissions.listPending();
  assert.ok(permission);
  assert.equal(permission.runId, first.id);
  try {
    const second = await start(await session());
    const third = await start(await session());
    const key = randomUUID();
    const fourth = await start(await session(), key);
    assert.equal((await start(fourth.sessionId, key)).id, fourth.id);
    const ids = await Promise.all([session(), session(), session()]);
    const rest = await Promise.all(ids.map((id) => start(id)));
    assert.equal(starts.length, 7);
    assert.equal(new Set(store.repos.runs.listActive().map((run) => run.sessionId)).size, 7);
    const queued = await send(fourth.sessionId, 'follow up');
    assert.ok(queued.queuedMessage);
    assert.equal(starts.length, 7);
    const busy = await post<{ error: { code: string } }>(
      '/runs/' + fourth.id + '/retry',
      { idempotencyKey: randomUUID() },
      409,
    );
    assert.equal(busy.error.code, 'RUN_ACTIVE');
    const leases = new WorktreeLeaseManager();
    const slots = createExecutionSlots({
      store,
      directory: () => path,
      assertUnlocked: (p) => leases.assertUnlocked(p),
      hasPending: () => false,
      usingForkSource: () => false,
    });
    const idle = await session();
    assert.throws(() => slots.assertExecutionSlot(idle, join(path, 'nested'), 'interactive'), {
      code: 'RUN_ACTIVE',
    });
    await leases.runExclusive('repo', path, async () => {
      assert.throws(() => slots.assertExecutionSlot(idle, path, 'interactive'), {
        code: 'GIT_DIRECTORY_BUSY',
      });
    });
    await stop(fourth);
    await t.waitFor(() => assert.equal(starts.length, 8));
    assert.equal(store.get('runs', fourth.id).status, 'stopped');
    assert.equal(starts.at(-1)?.sessionId, fourth.sessionId);
    assert.equal(starts.at(-1)?.prompt, 'follow up');
    assert.equal(store.get('runs', first.id).status, 'awaiting_permission');
    assert.equal(store.get('permissions', permission.id).status, 'pending');
    for (const run of [second, third, ...rest])
      assert.equal(store.get('runs', run.id).status, 'running');
  } finally {
    await app.permissions.decide(permission.id, 'deny', permission.version);
    await denied;
  }
});

test('scheduled dispatch keeps its cap on ordinary targets, including manual runs and queued replay', async (t) => {
  const { app, project, start, session, stop, send, starts } = await fixture(t);
  const main = await start(await session());
  const idle = await session();
  const task = (targetSessionId: string, overlapPolicy: 'skip' | 'queue') =>
    app.schedules.create({
      projectId: project.id,
      title: 'scheduled check',
      prompt: 'scheduled',
      timing: { kind: 'manual' },
      timeZone: 'UTC',
      targetMode: 'session',
      targetSessionId,
      overlapPolicy,
    });
  const scheduler = app.scheduleScheduler;
  const busy = task(main.sessionId, 'skip');
  assert.equal(
    (await scheduler.trigger(busy.id, { triggerKind: 'agent' })).run.skipReason,
    'session_busy',
  );
  const second = await start(await session());
  const skip = task(idle, 'skip');
  assert.equal(
    (await scheduler.trigger(skip.id, { triggerKind: 'agent' })).run.skipReason,
    'concurrency_cap',
  );
  const third = await start(await session());
  const failed = await scheduler.runNow(skip.id);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.runId, null);
  assert.match(failed.error ?? '', /同时最多执行 3 个会话/u);
  const queued = task(main.sessionId, 'queue');
  const receipt = await scheduler.runNow(queued.id);
  assert.equal(receipt.status, 'dispatched');
  assert.equal(receipt.runId, null);
  const fourth = await start(idle);
  const fifth = await start(await session());
  assert.ok((await send(second.sessionId, 'next')).queuedMessage);
  await stop(main);
  await stop(second);
  await t.waitFor(() => assert.ok(starts.some((run) => run.prompt === 'next')));
  assert.equal(app.store.repos.schedules.findRunById(receipt.id)?.runId, null);
  await stop(third);
  await stop(fifth);
  await t.waitFor(() => assert.ok(app.store.repos.schedules.findRunById(receipt.id)?.runId));
  assert.equal(starts.filter((run) => run.scheduleMeta?.taskId === queued.id).length, 1);
  await stop(fourth);
  const retried = await scheduler.runNow(skip.id);
  assert.ok(retried.runId);
  assert.equal(app.store.get('runs', retried.runId).scheduleMeta?.taskId, skip.id);
});

test('discussion waits for capacity, then starts once after the third run stops', async (t) => {
  const { session, start, post, stop, starts } = await fixture(t);
  const parent = await session();
  const { thread } = await post<{ thread: { sessionId: string } }>(
    '/sessions/' + parent + '/side-chats',
    { idempotencyKey: randomUUID(), empty: true },
    201,
  );
  await start(parent);
  await start(await session());
  const third = await start(await session());
  const result = await post<SendSessionMessageResult>(
    '/sessions/' + thread.sessionId + '/messages',
    { text: 'discussion', idempotencyKey: randomUUID() },
    202,
  );
  assert.ok(result.queuedMessage);
  assert.equal(starts.length, 3);
  await stop(third);
  await t.waitFor(() => assert.equal(starts.length, 4));
  assert.equal(starts.at(-1)?.sessionId, thread.sessionId);
  assert.equal(starts.at(-1)?.sideChat?.mode, 'discussion');
});

test('a failed interactive start can be retried once by key without granting work to ticket stages', async (t) => {
  const { app, session, start, post, project, send, starts } = await fixture(t);
  await Promise.all(Array.from({ length: 3 }, async () => start(await session())));
  const id = await session();
  const { run: failed } = await send(id, 'fail startup');
  assert.ok(failed);
  assert.equal(failed.status, 'failed');
  assert.equal(app.store.repos.runs.listActive().length, 3);
  const key = randomUUID();
  const retry = () =>
    post<{ run: Run }>('/runs/' + failed.id + '/retry', { idempotencyKey: key }, 202);
  const { run } = await retry();
  assert.equal(run.retryOf, failed.id);
  assert.equal(run.mode, 'readonly');
  assert.equal((await retry()).run.id, run.id);
  assert.equal(starts.length, 4);

  const { ticket } = await post<{ ticket: { id: string; stages: { id: string }[] } }>(
    '/tickets',
    {
      title: 'capacity',
      description: 'test',
      projectId: project.id,
      baseBranch: 'main',
      skipPlan: false,
      useWorktree: true,
    },
    201,
  );
  const [stage] = ticket.stages;
  assert.ok(stage);
  const sessionId = await session();
  app.store.tickets.attachSession({
    ticketId: ticket.id,
    stageId: stage.id,
    sessionId,
    projectId: project.id,
    worktreeId: null,
    role: 'primary',
    createdAt: now(),
  });
  const blocked = await post<{ error: { code: string; retryable: boolean } }>(
    '/sessions/' + sessionId + '/messages',
    { text: 'ticket', idempotencyKey: randomUUID(), source: 'interactive' },
    409,
  );
  assert.equal(blocked.error.code, 'SERVER_BUSY');
  assert.equal(blocked.error.retryable, true);
  assert.equal(starts.length, 4);
});

test('channel admission still reports retryable capacity errors and accepts a retry after release', async (t) => {
  const { start, session, stop, post, starts } = await fixture(t);
  const chat = { channel: 'telegram', chatId: '100' };
  const bindingId = randomUUID();
  await post(
    '/channels/bindings',
    { ...chat, id: bindingId, label: 'fixture', username: null },
    201,
  );
  const { session: route } = await post<{ session: { routeRevision: string } }>(
    '/channels/sessions',
    { ...chat, bindingId, fresh: true },
    200,
  );
  const message = {
    ...chat,
    routeRevision: route.routeRevision,
    text: 'channel',
    idempotencyKey: randomUUID(),
  };
  await start(await session());
  await start(await session());
  const third = await start(await session());
  const blocked = await post<{ error: { code: string; retryable: boolean } }>(
    '/channels/messages',
    message,
    409,
  );
  assert.equal(blocked.error.code, 'SERVER_BUSY');
  assert.equal(blocked.error.retryable, true);
  assert.equal(starts.length, 3);
  await stop(third);
  const { run } = await post<SendSessionMessageResult>('/channels/messages', message, 202);
  assert.equal(run?.channelRouteRevision, route.routeRevision);
  assert.equal(starts.length, 4);
});
