/**
 * @file 验证会话删除的定时任务和通道解绑。
 * @implementation 以隔离的 SQLite 数据库验证事务回滚、版本冲突、暂停和旧投递围栏。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { AppError, emptyDraft, type Session } from '../../shared/types.js';
import { createChannelDeletionParticipant } from '../../server/modules/channels/deletion-participant.js';
import { requireChannelQueueRoute } from '../../server/infra/store/channel-queue-route.js';
import { createChannelSessionRouting } from '../../server/modules/channels/session-routing.js';
import { createTelegramOutbox } from '../../server/modules/channels/telegram/outbox.js';
import { createScheduleDeletionParticipant } from '../../server/modules/schedules/deletion-participant.js';
import { createScheduleScheduler } from '../../server/modules/schedules/scheduler.js';
import { createScheduleService } from '../../server/modules/schedules/service.js';
import { Store } from '../../server/store.js';

const at = '2026-11-30T10:00:00.000Z';
const clock = () => new Date(at);
const agents = { requireReady: () => assert.fail('Not using agents') };
const hasCode = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

function deferred() {
  let resolve: () => void = () => {
    throw new Error('Promise not initialized');
  };
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function markDeleting(store: Store, sessionId: string) {
  store.repos.sessionDeletion.create(
    {
      id: randomUUID(),
      rootSessionId: sessionId,
      requestParentSessionId: null,
      version: 'test',
      requestedAt: at,
      retryAt: at,
      attempts: 0,
      lastError: null,
      completedAt: null,
    },
    [{ sessionId, parentSessionId: null }],
  );
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-deletion-participants-'));
  const store = new Store(dir);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const project = (id: string) => {
    const path = join(dir, id);
    mkdirSync(path);
    return store.put('projects', {
      id,
      name: id,
      path,
      branch: '',
      available: true,
      createdAt: at,
    });
  };
  const workspace = project('project');
  const session = (projectId: string | null) => {
    const created = store.put('sessions', {
      id: randomUUID(),
      projectId,
      title: 'Session',
      status: 'active',
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      draft: emptyDraft(),
    });
    if (projectId) store.projectSessionRefs.attach(projectId, created.id, at);
    return created;
  };
  return { store, project, workspace, session };
}

test('schedule detach preserves history and only pauses active fixed schedules', async (t) => {
  const { store, workspace, session } = fixture(t);
  const target = session(workspace.id);
  const service = createScheduleService({ store, agents, clock });
  const input = {
    projectId: workspace.id,
    title: 'Task',
    prompt: 'Report',
    timing: { kind: 'manual' },
    timeZone: 'UTC',
  };
  const fixed = service.create(
    { ...input, targetMode: 'session', targetSessionId: target.id },
    { createdBy: 'agent', createdSessionId: target.id },
  );
  const dedicated = service.create({
    ...input,
    targetMode: 'new_once',
    targetSessionId: target.id,
  });
  const paused = service.create({ ...input, targetMode: 'session', targetSessionId: target.id });
  service.update(paused.id, { status: 'paused' });
  const alwaysNew = service.create({ ...input, targetMode: 'new' });
  store.repos.schedules.insertRun({
    id: randomUUID(),
    taskId: fixed.id,
    triggerKind: 'manual',
    scheduledFor: at,
    targetSessionId: target.id,
    runId: null,
    promptSnapshot: 'Report',
    status: 'completed',
    skipReason: null,
    error: null,
    idempotencyKey: null,
    triggerSource: null,
    chainDepth: 0,
    createdAt: at,
    finishedAt: at,
  });
  let notifications = 0;
  const participant = createScheduleDeletionParticipant(
    store,
    () => {
      notifications++;
    },
    clock,
  );
  const before = participant.inspect(target.id);
  assert.deepEqual(before.map(({ code }) => code).sort(), [
    'schedule_recreate',
    'schedule_reselect',
    'schedule_reselect',
  ]);
  service.update(fixed.id, { title: 'Same clock edit' });
  assert.notDeepEqual(participant.inspect(target.id), before);
  assert.throws(
    () =>
      store.transaction(() => {
        participant.detach?.(target.id);
        throw new Error('rollback');
      }),
    /rollback/,
  );
  assert.equal(service.get(fixed.id).targetSessionId, target.id);
  assert.equal(notifications, 0);
  store.transaction(() => {
    markDeleting(store, target.id);
    participant.detach?.(target.id);
  });
  participant.afterCommit?.();
  assert.equal(notifications, 1);
  assert.deepEqual(participant.inspect(target.id), []);
  assert.throws(() => store.get('sessions', target.id), hasCode('NOT_FOUND'));
  assert.throws(
    () => service.create({ ...input, targetMode: 'session', targetSessionId: target.id }),
    hasCode('NOT_FOUND'),
  );
  assert.equal(service.get(fixed.id).targetSessionId, null);
  assert.equal(service.get(fixed.id).status, 'paused');
  assert.equal(service.get(fixed.id).pauseReason, 'target_deleted');
  assert.equal(service.get(fixed.id).createdSessionId, target.id);
  assert.equal(service.listRuns(fixed.id)[0]?.targetSessionId, target.id);
  assert.deepEqual(
    [service.get(dedicated.id).targetSessionId, service.get(dedicated.id).status],
    [null, 'active'],
  );
  assert.equal(service.get(paused.id).pauseReason, 'manual');
  assert.deepEqual(service.get(alwaysNew.id), alwaysNew);
  assert.throws(
    () => service.update(fixed.id, { targetSessionId: target.id }),
    hasCode('NOT_FOUND'),
  );
  const scheduler = createScheduleScheduler({
    store,
    clock,
    isShuttingDown: () => false,
    sameSessionRunning: () => false,
    createSession: async () => assert.fail('Fixed tasks must not create a target'),
    createRun: async () => assert.fail('A deleted target cannot dispatch'),
  });
  const skipped = await scheduler.runNow(fixed.id);
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.skipReason, 'target_deleted');
  assert.equal(service.get(fixed.id).pauseReason, 'target_deleted');
  const edited = service.update(fixed.id, { title: 'Waiting for replacement' });
  assert.equal(edited.pauseReason, 'target_deleted');
  assert.throws(() => service.update(fixed.id, { status: 'active' }), hasCode('INVALID_INPUT'));
  const replacement = session(workspace.id);
  const reselected = service.update(fixed.id, { targetSessionId: replacement.id });
  assert.equal(reselected.status, 'paused');
  assert.equal(reselected.pauseReason, 'manual');
  const resumed = service.update(fixed.id, { status: 'active' });
  assert.equal(resumed.targetSessionId, replacement.id);
  assert.equal(resumed.pauseReason, null);
});

test('schedule dispatch cannot restore a detached target after resolving it, and new_once can recreate', async (t) => {
  const { store, workspace, session } = fixture(t);
  const target = session(workspace.id);
  const service = createScheduleService({ store, agents, clock });
  const task = service.create({
    projectId: workspace.id,
    title: 'Task',
    prompt: 'Report',
    timing: { kind: 'manual' },
    timeZone: 'UTC',
    targetMode: 'new_once',
    targetSessionId: target.id,
  });
  const scheduler = createScheduleScheduler({
    store,
    clock,
    isShuttingDown: () => false,
    sameSessionRunning: () => false,
    createSession: async () => session(workspace.id),
    createRun: async (id) => ({
      queuedMessage: { id, text: 'Report', createdAt: at, error: null },
    }),
  });
  const pending = scheduler.runNow(task.id);
  const participant = createScheduleDeletionParticipant(store, undefined, clock);
  store.transaction(() => {
    markDeleting(store, target.id);
    participant.detach?.(target.id);
  });
  await assert.rejects(pending, hasCode('SCHEDULE_CONFLICT'));
  assert.equal(service.get(task.id).targetSessionId, null);
  assert.deepEqual(service.listRuns(task.id), []);
  const run = await scheduler.runNow(task.id);
  assert.ok(run.targetSessionId && run.targetSessionId !== target.id);
  assert.equal(service.get(task.id).targetSessionId, run.targetSessionId);
});

test('an in-flight schedule failure does not replace target_deleted or lose the historical target', async (t) => {
  const { store, workspace, session } = fixture(t);
  const target = session(workspace.id);
  const service = createScheduleService({ store, agents, clock });
  const task = service.create({
    projectId: workspace.id,
    title: 'Task',
    prompt: 'Report',
    timing: { kind: 'manual' },
    targetMode: 'session',
    targetSessionId: target.id,
  });
  const entered = deferred();
  const resume = deferred();
  const scheduler = createScheduleScheduler({
    store,
    clock,
    sameSessionRunning: () => false,
    isShuttingDown: () => false,
    createSession: async () => assert.fail('The target already exists'),
    createRun: async () => {
      entered.resolve();
      await resume.promise;
      store.get('sessions', target.id);
      return assert.fail('The target should be unavailable');
    },
  });
  const pending = scheduler.runNow(task.id);
  await entered.promise;
  const participant = createScheduleDeletionParticipant(store, undefined, clock);
  store.transaction(() => {
    markDeleting(store, target.id);
    participant.detach?.(target.id);
  });
  const detached = service.get(task.id);
  resume.resolve();
  const failed = await pending;
  assert.equal(failed.status, 'failed');
  assert.equal(failed.targetSessionId, target.id);
  assert.equal(detached.pauseReason, 'target_deleted');
  assert.deepEqual(service.get(task.id), detached);
});

test('channel detach invalidates old Telegram delivery, keeps pairing, and only rebuilds assistant routes', async (t) => {
  const { store, workspace, session } = fixture(t);
  const target = session(workspace.id);
  const other = session(workspace.id);
  const assistant = session(null);
  for (const linked of [target, other])
    store.projectSessionRefs.attach(workspace.id, linked.id, linked.createdAt);
  const routing = createChannelSessionRouting(
    store,
    {
      create: async (input, persist) =>
        store.transaction(() => {
          const created = session(input.projectId ?? null);
          if (input.projectId)
            store.projectSessionRefs.attach(input.projectId, created.id, created.createdAt);
          persist?.(created);
          return created;
        }),
    },
    async () => assert.fail('Old routes must never start a run'),
    {
      nativeExecution: false,
      agents,
      stopRun: (run) => run,
    },
  );
  const bind = (chatId: string, linked: Session, assistantSessionId: string | null) => {
    const channel = 'telegram' as const;
    const bindingId = randomUUID();
    const routeRevision = randomUUID();
    store.channels.upsertBinding({
      channel,
      chatId,
      id: bindingId,
      label: 'Private',
      username: null,
      createdAt: at,
    });
    store.channels.upsertSession({
      channel,
      chatId,
      atelierSessionId: linked.id,
      ...(linked.projectId
        ? { targetKind: 'project', projectId: linked.projectId, workspacePath: workspace.path }
        : { targetKind: 'assistant', projectId: null, workspacePath: '' }),
      updatedAt: at,
      routeRevision,
      assistantSessionId,
      executionMode: 'readonly',
    });
    return { channel, chatId, bindingId, routeRevision };
  };
  const linked = bind('100', target, assistant.id);
  const standalone = bind('200', assistant, assistant.id);
  store.channels.putTelegramSetting('bot', '500');
  const receipt = store.repos.telegram.admit({
    botId: '500',
    ...linked,
    updateId: 1,
    digest: 'stable',
    privateChat: true,
    text: 'Report',
  });
  assert.equal(store.repos.telegram.batches.start(receipt.id, target.id, Date.now(), false), 1);
  const participant = createChannelDeletionParticipant(store);
  assert.deepEqual(
    participant.inspect(target.id).map(({ code }) => code),
    ['channel_reselect'],
  );
  assert.deepEqual(
    participant.inspect(assistant.id).map(({ code }) => code),
    ['channel_assistant_reference', 'channel_recreate'],
  );
  assert.throws(
    () =>
      store.transaction(() => {
        participant.detach?.(target.id);
        throw new Error('rollback');
      }),
    /rollback/,
  );
  assert.equal(store.repos.telegram.findById(receipt.id)?.state, 'received');
  store.transaction(() => participant.detach?.(target.id));
  assert.equal(store.channels.findBinding(linked.channel, linked.chatId)?.id, linked.bindingId);
  assert.equal(store.repos.telegram.findById(receipt.id)?.state, 'rejected');
  assert.equal(store.repos.telegram.findById(receipt.id)?.batchSessionId, target.id);
  assert.throws(
    () => requireChannelQueueRoute(store, { ...linked, sourceId: receipt.id }),
    hasCode('CHANNEL_ROUTE_CHANGED'),
  );
  const outbox = createTelegramOutbox(store, () => undefined);
  assert.equal(
    outbox.claim({ botId: '500', generation: randomUUID(), id: receipt.id, part: 0 }),
    false,
  );
  const resolveProject = (fresh: boolean) => routing.resolve({ ...linked, fresh });
  await assert.rejects(resolveProject(false), hasCode('CHANNEL_SESSION_UNAVAILABLE'));
  await assert.rejects(resolveProject(true), hasCode('CHANNEL_SESSION_UNAVAILABLE'));
  const placeholder = routing.get(linked.channel, linked.chatId);
  assert.ok(placeholder && placeholder.projectId === workspace.id);
  assert.notEqual(placeholder.atelierSessionId, target.id);
  assert.notEqual(placeholder.routeRevision, linked.routeRevision);
  assert.throws(
    () =>
      routing.set({
        ...linked,
        expectedRevision: linked.routeRevision,
        target: { kind: 'session', sessionId: other.id },
      }),
    hasCode('CHANNEL_ROUTE_CHANGED'),
  );
  const selected = await routing.set({
    ...linked,
    expectedRevision: placeholder.routeRevision,
    target: { kind: 'session', sessionId: other.id },
  });
  assert.equal(selected.atelierSessionId, other.id);
  assert.equal(selected.assistantSessionId, assistant.id);
  store.transaction(() => participant.detach?.(assistant.id));
  const current = routing.get(linked.channel, linked.chatId);
  assert.equal(current?.atelierSessionId, other.id);
  assert.equal(current?.assistantSessionId, null);
  assert.notEqual(current?.routeRevision, selected.routeRevision);
  const [rebuilt, same] = await Promise.all([
    routing.resolve({ ...standalone, fresh: false }),
    routing.resolve({ ...standalone, fresh: false }),
  ]);
  assert.equal(rebuilt.targetKind, 'assistant');
  assert.equal(rebuilt.projectId, null);
  assert.notEqual(rebuilt.atelierSessionId, assistant.id);
  assert.equal(same.atelierSessionId, rebuilt.atelierSessionId);

  const pending = routing.set({
    ...linked,
    expectedRevision: current?.routeRevision ?? null,
    target: { kind: 'session', sessionId: target.id },
  });
  store.transaction(() => markDeleting(store, target.id));
  await assert.rejects(Promise.resolve(pending), hasCode('CHANNEL_SESSION_UNAVAILABLE'));
  assert.deepEqual(routing.get(linked.channel, linked.chatId), current);
});
