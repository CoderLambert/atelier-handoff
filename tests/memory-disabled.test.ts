/**
 * @file 隔离验证会话或本轮停用自动记忆的持久化边界。
 * @implementation 通过真实 HTTP 与 SQLite 逐项核对草稿、队列、重试和分叉，运行及 SDK 分叉只用本地替身。
 * @updated 2027-01-01T01:01:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import { createApp } from '#server/app.js';
import { MessageQueue, queuedIntent } from '#server/modules/runs/index.js';
import { SessionForks } from '#server/modules/sessions/forks.js';
import { now, type Run } from '#shared/types.js';

const entry = z.object({ id: z.uuid(), memoryDisabled: z.literal(true).optional() });
const created = z.object({ session: entry });
const started = z.object({ run: entry });
const queued = z.object({
  queuedMessage: z.object({ id: z.uuid(), insertion: z.string().optional() }),
});

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-memory-pause-'));
  const path = join(root, 'project');
  await mkdir(path);
  const pairing = randomUUID();
  const starts: Run[] = [];
  const app = await createApp({
    root,
    data: join(root, 'data'),
    desktopPairing: pairing,
    runnerFactory: (store) => ({
      start(run) {
        starts.push(store.update('runs', run.id, { status: 'running', startedAt: now() }));
      },
      stop(id) {
        const run = store.update('runs', id, { status: 'stopped', endedAt: now() });
        store.event(id, run.sessionId, 'run.finished', { status: 'stopped' });
      },
      insert() {
        assert.fail('a mismatched turn must not reuse the current context');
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
  const { csrfToken } = z
    .object({ csrfToken: z.string() })
    .parse(await (await fetch(url + '/bootstrap', { headers })).json());
  async function post(
    route: string,
    body: unknown,
    status: number,
    method = 'POST',
  ): Promise<unknown> {
    const response = await fetch(url + route, {
      method,
      headers: { ...headers, 'x-atelier-token': csrfToken },
      body: JSON.stringify(body),
    });
    const result: unknown = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  const { project } = z.object({ project: entry }).parse(await post('/projects', { path }, 201));
  const create = async (input: object = {}) =>
    created.parse(await post('/sessions', { projectId: project.id, ...input }, 201)).session;
  const send = (id: string, input: object = {}, status = 202) =>
    post(
      '/sessions/' + id + '/messages',
      { text: 'task', mode: 'edit', idempotencyKey: randomUUID(), ...input },
      status,
    );
  const stop = (id: string) => post('/runs/' + id + '/stop', {}, 200);
  return { store: app.store, projectId: project.id, starts, post, create, send, stop };
}

test('a session opt-out survives duplicate creation, later turns and a fork', async (t) => {
  const { create, post, projectId, store, send, stop } = await fixture(t);
  const draftId = randomUUID();
  const input = { draftId, memoryDisabled: true };
  const session = await create(input);
  assert.equal(session.memoryDisabled, true);
  assert.deepEqual(await create(input), session);
  await post('/sessions', { projectId, draftId }, 409);
  const ordinary = await create({ draftId: randomUUID() });
  assert.equal(ordinary.memoryDisabled, undefined);
  await post('/sessions', { projectId, draftId: ordinary.id, memoryDisabled: true }, 409);

  const first = started.parse(await send(session.id)).run;
  assert.equal(first.memoryDisabled, true);
  const pending = queued.parse(await send(session.id)).queuedMessage;
  const item = new MessageQueue(store).pending(session.id, pending.id);
  assert.equal(queuedIntent.parse(item?.intent).request.memoryDisabled, true);
  await stop(first.id);
  await t.waitFor(() => assert.equal(store.sessionSnapshots.read(session.id).runs.length, 2));
  const snapshot = store.sessionSnapshots.read(session.id);
  assert.equal(snapshot.session.memoryDisabled, true);
  assert.ok(snapshot.runs.every((run) => run.memoryDisabled));
  const message = snapshot.messages.find((m) => m.runId === first.id);
  assert.ok(message);
  store.update('messages', message.id, {
    forkAnchor: { sdkSessionId: randomUUID(), messageId: randomUUID() },
  });
  const forks = new SessionForks(store, async () => randomUUID());
  const branch = await forks.create(session.id, {
    messageId: message.id,
    idempotencyKey: randomUUID(),
  });
  assert.equal(branch.memoryDisabled, true);
  const branched = started.parse(await send(branch.id)).run;
  assert.equal(branched.memoryDisabled, true);
  await stop(branched.id);
  for (const run of snapshot.runs) if (run.status === 'running') await stop(run.id);
});

test('one-turn opt-out stays on the queued and retried run, not the session', async (t) => {
  const { create, post, store, send, stop, starts } = await fixture(t);
  const { id } = await create();
  const first = started.parse(await send(id)).run;
  assert.equal(first.memoryDisabled, undefined);
  const key = randomUUID();
  const body = { memoryDisabled: true, idempotencyKey: key };
  const pending = queued.parse(await send(id, body)).queuedMessage;
  assert.equal(pending.insertion, 'priority');
  await post(
    '/sessions/' + id + '/message-queue/' + pending.id + '/insert',
    { runId: first.id, mode: 'live' },
    409,
  );
  await send(id, { idempotencyKey: key }, 409);
  await stop(first.id);
  await t.waitFor(() => assert.equal(starts.length, 2));
  const paused = started.parse(await send(id, body)).run;
  assert.equal(paused.id, starts[1]?.id);
  assert.equal(paused.memoryDisabled, true);
  assert.equal(store.get('sessions', id).memoryDisabled, undefined);
  await stop(paused.id);
  const retry = started.parse(
    await post('/runs/' + paused.id + '/retry', { idempotencyKey: randomUUID() }, 202),
  ).run;
  assert.equal(retry.memoryDisabled, true);
  await stop(retry.id);
  const later = started.parse(await send(id)).run;
  assert.equal(later.memoryDisabled, undefined);
  await stop(later.id);
});

test('invalid opt-outs fail before creating records and draft state never overrides a send', async (t) => {
  const { create, post, projectId, store, send, starts, stop } = await fixture(t);
  const { id } = await create();
  for (const memoryDisabled of [false, null, 'true']) {
    await post('/sessions', { projectId, memoryDisabled }, 400);
    await send(id, { memoryDisabled }, 400);
  }
  assert.equal(starts.length, 0);
  const draft = { ...store.get('sessions', id).draft, text: 'task' };
  await post('/sessions/' + id, { draft: { ...draft, memoryPause: 'session' } }, 400, 'PATCH');
  await post('/sessions/' + id, { draft: { ...draft, memoryPause: 'turn' } }, 200, 'PATCH');
  assert.equal(store.get('sessions', id).draft.memoryPause, 'turn');
  const sent = started.parse(await send(id)).run;
  assert.equal(sent.memoryDisabled, undefined);
  assert.equal(store.get('sessions', id).draft.memoryPause, undefined);
  await stop(sent.id);
});

test('a side conversation keeps its parent session opt-out when promoted', async (t) => {
  const { create, post, send, stop } = await fixture(t);
  const parent = await create({ memoryDisabled: true });
  const route = '/sessions/' + parent.id + '/side-chats';
  const { thread } = z
    .object({ thread: z.object({ sessionId: z.uuid() }) })
    .parse(await post(route, { idempotencyKey: randomUUID(), empty: true }, 201));
  const promoted = created.parse(await post(route + '/' + thread.sessionId + '/promote', {}, 200));
  assert.equal(promoted.session.memoryDisabled, true);
  const turn = started.parse(await send(thread.sessionId)).run;
  assert.equal(turn.memoryDisabled, true);
  await stop(turn.id);
});
