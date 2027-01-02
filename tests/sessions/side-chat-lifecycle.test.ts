/**
 * @file 验证侧聊的 SQLite 持久化、项目隔离与 HTTP 生命周期。
 * @implementation 在隔离临时目录内启动真实 HTTP 和 SQLite，不访问模型服务。
 * @updated 2027-01-02T11:30:00+08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import {
  sessionDeletionPreviewSchema,
  sessionDeletionStatusSchema,
} from '../../shared/sessions/session-deletion.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import {
  channelActivitySchema,
  channelSessionMappingSchema,
} from '../../shared/channels/channels.js';
import { emptyDraft, type AppConfig, type Run, type Session } from '../../shared/types.js';
import { LATEST_SCHEMA_VERSION, Store } from '../../server/store.js';
import { createApp } from '../../server/app.js';

const at = '2026-11-29T00:00:00.000Z';
const linux = { skip: process.platform !== 'linux' };
const threadEnvelope = z.strictObject({
  thread: z.strictObject({
    sessionId: z.uuid(),
    parentSessionId: z.uuid(),
    projectId: z.uuid(),
    title: z.string(),
    mode: z.enum(['discussion', 'project']),
    createdAt: z.string(),
    anchorMessageId: z.uuid().nullable(),
    contextState: z.enum(['none', 'ready', 'limited']),
  }),
});
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const threadsEnvelope = z.strictObject({ threads: threadEnvelope.shape.thread.array() });
const sessionsList = z.object({ items: z.array(z.object({ id: z.string() })) });
const bootstrap = z.object({
  csrfToken: z.string(),
  sessions: sessionsList.shape.items,
  workspaceLocation: z.string().optional(),
  workspaceLastSession: z.string().optional(),
});

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-side-chat-'));
  const workspace = join(root, 'project');
  const data = join(root, 'state');
  await mkdir(workspace);
  const desktopPairing = randomUUID();
  const app = await createApp({ root, data, desktopPairing });
  t.after(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  const pairingHeaders = { 'x-atelier-desktop-pairing': desktopPairing };
  const token = bootstrap.parse(
    await (await fetch(`${origin}/api/bootstrap`, { headers: pairingHeaders })).json(),
  ).csrfToken;
  const request = (path: string, method = 'GET', input?: unknown) =>
    fetch(`${origin}/api${path}`, {
      method,
      headers: { ...pairingHeaders, 'x-atelier-token': token, 'content-type': 'application/json' },
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
  const config = {
    ...app.store.config(),
    gateway: 'http://127.0.0.1:7890',
    managedGateway: false,
    model: 'fixture-model',
  };
  app.store.setConfig(config);
  function parent(projectId = randomUUID()) {
    const path = join(workspace, projectId);
    mkdirSync(path, { recursive: true });
    app.store.put('projects', {
      id: projectId,
      path,
      name: 'Project',
      branch: '',
      available: true,
      createdAt: at,
    });
    const session = app.store.put('sessions', {
      id: randomUUID(),
      projectId,
      title: 'Source',
      status: 'active',
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      draft: emptyDraft(),
    });
    app.store.projectSessionRefs.attach(projectId, session.id, at);
    return session;
  }
  return { app, config, parent, request, data };
}

const sidePath = (parentId: string, childId?: string) =>
  `/sessions/${parentId}/side-chats${childId === undefined ? '' : `/${childId}`}`;

test(
  'real HTTP uses the idempotency key, separates project memberships, hides drafts and promotes the same session',
  linux,
  async (t) => {
    const { app, parent, request } = await fixture(t);
    const source = parent();
    const foreign = parent();
    const id = randomUUID();
    const input = { idempotencyKey: id, empty: true };
    const create = await request(sidePath(source.id), 'POST', input);
    assert.equal(create.status, 201, await create.clone().text());
    const { thread } = threadEnvelope.parse(await create.json());
    assert.equal(thread.sessionId, id);
    assert.equal(thread.parentSessionId, source.id);
    assert.equal(thread.projectId, source.projectId);
    assert.equal(thread.mode, 'discussion');
    assert.equal(thread.contextState, 'none');
    const replay = await request(sidePath(source.id), 'POST', input);
    assert.deepEqual(threadEnvelope.parse(await replay.json()).thread, thread);
    assert.equal((await request(sidePath(source.id), 'POST', { idempotencyKey: id })).status, 409);
    assert.equal((await request(sidePath(foreign.id), 'POST', input)).status, 409);
    assert.equal(
      (await request(sidePath(foreign.id, id), 'PATCH', { mode: 'project' })).status,
      404,
    );
    assert.equal(
      (await request(sidePath(id), 'POST', { idempotencyKey: randomUUID(), empty: true })).status,
      404,
    );
    assert.deepEqual(
      threadsEnvelope.parse(await (await request(sidePath(source.id))).json()).threads,
      [thread],
    );
    assert.ok(
      !sessionsList
        .parse(await (await request('/sessions')).json())
        .items.some((item) => item.id === id),
    );
    const hiddenPath = `/sessions/${id}`;
    const parentPath = `/sessions/${source.id}/side-chat`;
    assert.equal(
      (await request('/settings/workspace-location', 'PATCH', { path: parentPath })).status,
      200,
    );
    assert.equal(
      (await request('/settings/workspace-location', 'PATCH', { path: hiddenPath })).status,
      404,
    );
    let initial = bootstrap.parse(await (await request('/bootstrap')).json());
    assert.equal(initial.workspaceLocation, parentPath);
    assert.equal(initial.workspaceLastSession, source.id);
    assert.ok(!initial.sessions.some((item) => item.id === id));
    app.store.workspaceLayout.saveLocation(hiddenPath);
    initial = bootstrap.parse(await (await request('/bootstrap')).json());
    assert.equal(initial.workspaceLocation, undefined);
    assert.equal(initial.workspaceLastSession, undefined);
    assert.equal(
      (await request(sidePath(source.id, id), 'PATCH', { mode: 'project' })).status,
      200,
    );
    const promoted = await request(`${sidePath(source.id, id)}/promote`, 'POST');
    assert.equal(promoted.status, 200, await promoted.clone().text());
    assert.equal(
      z.object({ session: sessionsList.shape.items.element }).parse(await promoted.json()).session
        .id,
      id,
    );
    assert.equal(app.store.sideChats.get(id)?.promoted, true);
    assert.deepEqual(
      threadsEnvelope.parse(await (await request(sidePath(source.id))).json()).threads,
      [],
    );
    assert.ok(
      sessionsList
        .parse(await (await request('/sessions')).json())
        .items.some((item) => item.id === id),
    );
    const parentEndpoint = `/sessions/${source.id}`;
    const preview = sessionDeletionPreviewSchema.parse(
      await (await request(`${parentEndpoint}/deletion-preview`)).json(),
    );
    assert.ok(!preview.sessionIds.includes(id));
    assert.equal(
      (await request(parentEndpoint, 'DELETE', { version: '0'.repeat(64) })).status,
      409,
    );
    assert.equal(
      (await request(parentEndpoint, 'DELETE', { version: preview.version })).status,
      202,
    );
    assert.equal(app.store.get('sessions', id).projectId, source.projectId);
    assert.equal(app.store.sideChats.get(id)?.parentSessionId, source.id);
  },
);

test(
  'opening a parent side chat concurrently reuses one child without affecting other parents',
  linux,
  async (t) => {
    const { app, parent, request } = await fixture(t);
    const source = parent();
    const other = parent();
    const ensure = (id: string) =>
      request(sidePath(id), 'POST', { idempotencyKey: randomUUID(), reuseExisting: true });
    const empty = await request(sidePath(source.id), 'POST', {
      idempotencyKey: randomUUID(),
      reuseExisting: true,
      empty: true,
    });
    assert.equal(empty.status, 400);
    const [opened, simultaneous, independent] = await Promise.all([
      ensure(source.id),
      ensure(source.id),
      ensure(other.id),
    ]);
    const [first, same, second] = await Promise.all(
      [opened, simultaneous, independent].map(async (response) => {
        assert.equal(response.status, 201, await response.clone().text());
        return threadEnvelope.parse(await response.json()).thread;
      }),
    );
    assert.ok(first && same && second);
    assert.deepEqual(first, same);
    assert.notEqual(first.sessionId, second.sessionId);
    assert.equal(second.parentSessionId, other.id);
    assert.equal(app.store.repos.runs.latestBySession(first.sessionId), undefined);
    const explicit = await request(sidePath(source.id), 'POST', { idempotencyKey: randomUUID() });
    assert.equal(explicit.status, 201);
    assert.notEqual(threadEnvelope.parse(await explicit.json()).thread.sessionId, first.sessionId);
    const result = await request(sidePath(source.id));
    assert.equal(threadsEnvelope.parse(await result.json()).threads.length, 2);
  },
);

function runFor(session: Session, config: AppConfig, changes: Partial<Run> = {}): Run {
  return {
    id: randomUUID(),
    sessionId: session.id,
    projectId: session.projectId,
    prompt: 'not copied',
    status: 'completed',
    mode: 'readonly',
    createdAt: at,
    startedAt: at,
    endedAt: '2026-11-29T00:00:10.000Z',
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config,
    ...changes,
  };
}

test(
  'Telegram status and explicit channel bindings cannot expose unpromoted side chats',
  linux,
  async (t) => {
    const { app, config, parent, request } = await fixture(t);
    const source = parent();
    const id = randomUUID();
    assert.equal(
      (await request(sidePath(source.id), 'POST', { idempotencyKey: id, empty: true })).status,
      201,
    );
    const child = app.store.put('sessions', {
      ...app.store.get('sessions', id),
      title: 'Hidden discussion',
    });
    const visibleRun = app.store.put(
      'runs',
      runFor(source, config, { status: 'running', endedAt: null }),
    );
    app.store.put('runs', runFor(child, config, { status: 'running', endedAt: null }));
    app.store.repos.messageQueue.enqueue({
      id: randomUUID(),
      sessionId: id,
      requestKey: randomUUID(),
      bodyHash: 'hidden',
      data: '{}',
    });
    const binding = app.store.channels.upsertBinding({
      id: randomUUID(),
      chatId: '99',
      channel: 'telegram',
      label: 'Private',
      username: null,
      createdAt: at,
    });
    const routeRevision = randomUUID();
    const current = app.store.channels.upsertSession({
      targetKind: 'project',
      channel: binding.channel,
      chatId: binding.chatId,
      atelierSessionId: source.id,
      projectId: source.projectId!,
      workspacePath: app.store.get('projects', source.projectId!).path,
      routeRevision,
      updatedAt: at,
      assistantSessionId: null,
      executionMode: 'readonly',
    });
    const activityPath = `/channels/activity/telegram/99?bindingId=${binding.id}`;
    const activity = channelActivitySchema.parse(await (await request(activityPath)).json());
    assert.equal(activity.sessionId, source.id);
    assert.equal(activity.running, 1);
    assert.equal(activity.queued, 0);
    assert.deepEqual(activity.activeRuns, [
      { id: visibleRun.id, status: 'running', sessionTitle: source.title },
    ]);
    const bind = (sessionId: string, expectedRevision: string | null) =>
      request('/channels/sessions', 'PUT', {
        channel: binding.channel,
        chatId: binding.chatId,
        bindingId: binding.id,
        expectedRevision,
        target: { kind: 'session', sessionId },
        executionMode: 'readonly',
      });
    assert.equal((await bind(id, routeRevision)).status, 409);
    app.store.channels.upsertSession({ ...current, atelierSessionId: id });
    const detail = z.object({ session: channelSessionMappingSchema.nullable() });
    const channelList = z.object({ items: channelSessionMappingSchema.array() });
    assert.equal(
      detail.parse(await (await request('/channels/sessions/telegram/99')).json()).session,
      null,
    );
    assert.deepEqual(
      channelList.parse(await (await request('/channels/sessions?channel=telegram')).json()).items,
      [],
    );
    assert.equal(
      channelActivitySchema.parse(await (await request(activityPath)).json()).sessionId,
      null,
    );
    const repair = await bind(source.id, null);
    assert.equal(repair.status, 200, await repair.clone().text());
    assert.equal(detail.parse(await repair.json()).session?.atelierSessionId, source.id);
  },
);

const second = (seconds: number) => `2026-11-29T00:00:${String(seconds).padStart(2, '0')}.000Z`;

test(
  'freezes only bounded authorized messages and safe receipts before a committed anchor',
  linux,
  async (t) => {
    const { app, config, parent, request } = await fixture(t);
    const source = parent();
    const foreign = parent();
    const old = app.store.put(
      'runs',
      runFor(source, { ...config, gateway: 'http://localhost:12345' }),
    );
    const completed = app.store.put('runs', runFor(source, config));
    const active = app.store.put(
      'runs',
      runFor(source, config, { status: 'running', endedAt: null }),
    );
    const foreignRun = app.store.put('runs', runFor(foreign, config));
    const add = (
      run: Run,
      role: 'user' | 'assistant',
      text: string,
      time: number,
      order?: number,
    ) =>
      app.store.put('messages', {
        id: randomUUID(),
        sessionId: run.sessionId,
        runId: run.id,
        role,
        text,
        createdAt: second(time),
        ...(order === undefined ? {} : { transcriptOrder: order }),
      });
    add(old, 'user', 'OLD_ROUTE_MESSAGE', 0);
    add(
      completed,
      'user',
      'Retain the intent; Authorization: Bearer never-export-this-fixture-token',
      1,
      1,
    );
    const anchor = add(completed, 'assistant', 'Approved reply before the cutoff', 4, 4);
    add(completed, 'assistant', 'AFTER_ANCHOR', 5, 5);
    const activeUser = add(active, 'user', 'Committed while running', 11);
    const partial = add(active, 'assistant', 'INCOMPLETE_ASSISTANT', 12);
    const foreignAnchor = add(foreignRun, 'user', 'FOREIGN_MESSAGE', 1);
    for (const [tool, order] of [
      ['Read', 2],
      ['Bash', 3],
      ['Grep', 5],
    ] as const)
      app.store.put('tools', {
        id: randomUUID(),
        sessionId: completed.sessionId,
        runId: completed.id,
        name: tool,
        status: 'succeeded',
        startedAt: second(2),
        endedAt: second(3),
        transcriptOrder: order,
        inputSummary: 'RAW_INPUT',
        output: 'RAW_OUTPUT',
      });
    app.store.put('sessions', { ...source, draft: { ...emptyDraft(), text: 'PRIVATE_DRAFT' } });
    const create = (idempotencyKey: string, anchorMessageId?: string) =>
      request(sidePath(source.id), 'POST', {
        idempotencyKey,
        ...(anchorMessageId ? { anchorMessageId } : {}),
      });
    assert.equal((await create(randomUUID(), foreignAnchor.id)).status, 404);
    assert.equal((await create(randomUUID(), partial.id)).status, 409);
    const id = randomUUID();
    const response = await create(id, anchor.id);
    assert.equal(response.status, 201, await response.clone().text());
    const { thread } = threadEnvelope.parse(await response.json());
    assert.equal(thread.anchorMessageId, anchor.id);
    assert.equal(thread.contextState, 'limited');
    const saved = app.store.sideChats.get(id);
    assert.ok(saved?.routeKey);
    assert.deepEqual(
      saved.seed.history.map((item) => item.role),
      ['user', 'assistant'],
    );
    assert.match(saved.seed.history[0]?.text ?? '', /Retain the intent/);
    assert.equal(saved.seed.history[1]?.text, anchor.text);
    assert.deepEqual(saved.seed.toolReceipts, [{ tool: 'Read', status: 'succeeded' }]);
    assert.doesNotMatch(
      JSON.stringify(saved.seed),
      /never-export-this|OLD_ROUTE|AFTER_ANCHOR|INCOMPLETE_ASSISTANT|FOREIGN_MESSAGE|RAW_INPUT|RAW_OUTPUT|PRIVATE_DRAFT/,
    );
    assert.equal(app.store.get('sessions', id).draft.text, '');
    assert.equal(app.store.get('sessions', id).sdkSessionId, null);
    assert.deepEqual(app.store.sessionSnapshots.readRecovery(id).messages, []);
    app.store.update('messages', anchor.id, { text: 'LATER_CHANGE' });
    assert.deepEqual(
      threadEnvelope.parse(await (await create(id, anchor.id)).json()).thread,
      thread,
    );
    assert.deepEqual(app.store.sideChats.get(id)?.seed, saved.seed);
    const latestId = randomUUID();
    assert.equal((await create(latestId, activeUser.id)).status, 201);
    assert.ok(
      app.store.sideChats.get(latestId)?.seed.history.some((row) => row.text === activeUser.text),
    );
    app.store.setConfig({ ...config, gateway: 'http://127.0.0.1:12346' });
    const differentRoute = randomUUID();
    assert.equal(
      threadEnvelope.parse(await (await create(differentRoute)).json()).thread.contextState,
      'limited',
    );
    assert.equal(app.store.sideChats.get(differentRoute)?.routeKey, null);
    assert.deepEqual(app.store.sideChats.get(differentRoute)?.seed.history, []);
    app.store.setConfig({ ...config, gateway: 'https://not-loopback.example' });
    assert.equal((await create(randomUUID())).status, 409);
  },
);

test(
  'rejects busy child changes and locks every unpromoted child before deleting the parent',
  linux,
  async (t) => {
    const { app, config, parent, request } = await fixture(t);
    const source = parent();
    const childId = randomUUID();
    const peerId = randomUUID();
    for (const id of [childId, peerId])
      assert.equal(
        (await request(sidePath(source.id), 'POST', { idempotencyKey: id, empty: true })).status,
        201,
      );
    const endpoint = sidePath(source.id, childId);
    const parentEndpoint = `/sessions/${source.id}`;
    const deletePreview = async (path: string) =>
      sessionDeletionPreviewSchema.parse(await (await request(`${path}/deletion-preview`)).json());
    const confirm = async (path: string) =>
      request(path, 'DELETE', { version: (await deletePreview(path)).version });
    const child = app.store.get('sessions', childId);
    const run = app.store.put('runs', runFor(child, config, { status: 'running', endedAt: null }));
    assert.equal((await request(endpoint, 'PATCH', { mode: 'project' })).status, 409);
    assert.equal((await request(`${endpoint}/promote`, 'POST')).status, 409);
    assert.equal((await confirm(parentEndpoint)).status, 409);
    assert.ok(app.store.sideChats.get(peerId));
    app.store.update('runs', run.id, { status: 'completed', endedAt: second(10) });
    const permissionId = randomUUID();
    app.store.put('permissions', {
      id: permissionId,
      runId: run.id,
      sessionId: childId,
      toolCallId: randomUUID(),
      kind: 'write',
      path: null,
      command: null,
      before: null,
      after: null,
      diff: '',
      baseFingerprint: null,
      version: '1',
      status: 'pending',
      createdAt: at,
      expiresAt: second(30),
      reason: 'fixture',
    });
    assert.equal((await request(endpoint, 'PATCH', { mode: 'project' })).status, 409);
    assert.equal((await confirm(endpoint)).status, 409);
    app.store.update('permissions', permissionId, { status: 'denied' });
    const queued = randomUUID();
    app.store.repos.messageQueue.enqueue({
      id: queued,
      sessionId: childId,
      requestKey: queued,
      bodyHash: 'fixture',
      data: '{}',
    });
    assert.equal((await request(`${endpoint}/promote`, 'POST')).status, 409);
    assert.equal((await confirm(parentEndpoint)).status, 409);
    app.store.repos.messageQueue.withdraw(childId, queued);
    const createWorktreeInput = {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'side',
      base: { kind: 'head' },
      expectedOid: 'a'.repeat(40),
    };
    assert.equal((await request(`${endpoint}/worktree`, 'POST', createWorktreeInput)).status, 409);
    assert.equal((await request(endpoint, 'PATCH', { mode: 'project' })).status, 200);
    assert.equal(
      (await request(`${endpoint}/worktree`, 'POST', { ...createWorktreeInput, mode: 'in_place' }))
        .status,
      409,
    );
    assert.equal(
      (await request(`/sessions/${childId}`, 'DELETE', { version: '0'.repeat(64) })).status,
      409,
    );
    assert.equal((await request(`/sessions/${childId}/terminals`)).status, 403);
    assert.equal(
      (await request(`/projects/${source.projectId}/files?sessionId=${childId}`)).status,
      403,
    );
    assert.equal(
      (await request(`/sessions/${childId}/commands/btw`, 'POST', { question: 'gone' })).status,
      404,
    );
    const entered = deferred();
    const resume = deferred();
    const removeFiles = app.files.deleteSessionFiles.bind(app.files);
    app.files.deleteSessionFiles = async (id) => {
      if (id === source.id) {
        entered.resolve();
        await resume.promise;
      }
      await removeFiles(id);
    };
    assert.equal(
      (await request(parentEndpoint, 'DELETE', { version: '0'.repeat(64) })).status,
      409,
    );
    const accepted = await confirm(parentEndpoint);
    assert.equal(accepted.status, 202);
    const operation = sessionDeletionStatusSchema.parse(await accepted.json());
    try {
      await entered.promise;
      assert.ok(operation.sessionIds.includes(childId) && operation.sessionIds.includes(peerId));
      assert.equal((await request(`${endpoint}/promote`, 'POST')).status, 409);
      assert.equal(
        (await request(`/sessions/${childId}`, 'PATCH', { title: 'racing update' })).status,
        404,
      );
      assert.equal(
        (await request(sidePath(source.id), 'POST', { idempotencyKey: randomUUID(), empty: true }))
          .status,
        409,
      );
      for (const id of operation.sessionIds)
        assert.equal((await request(`/sessions/${id}`)).status, 404);
    } finally {
      resume.resolve();
    }
    for (let poll = 0; poll < 100; poll++) {
      if (!app.store.repos.sessionDeletion.hasPending()) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(
      app.store.repos.sessionDeletion.find(operation.operationId)?.completedAt != null,
      true,
    );
    for (const id of operation.sessionIds) assert.equal(app.store.sideChats.get(id), undefined);
    assert.equal(app.store.repos.messageQueue.findByRequestKey(queued), undefined);
    app.store.assertForeignKeyIntegrity();
  },
);

test('migrates a v18 database and reopens a frozen thread without importing unrelated records', async () => {
  const data = await mkdtemp(join(tmpdir(), 'atelier-side-chat-v18-'));
  try {
    const previous = new Store(data);
    const id = randomUUID();
    const projectId = randomUUID();
    try {
      previous.put('projects', {
        id: projectId,
        name: 'Project',
        path: data,
        branch: '',
        available: true,
        createdAt: at,
      });
      previous.put('sessions', {
        id,
        projectId,
        title: 'Original',
        status: 'active',
        sdkSessionId: null,
        createdAt: at,
        updatedAt: at,
        draft: emptyDraft(),
      });
      removeTranscriptSchema(previous.db);
      previous.db.exec(
        'DROP TABLE telegram_updates; DROP TABLE side_chats; PRAGMA user_version=18;',
      );
    } finally {
      previous.close();
    }
    const upgraded = new Store(data);
    const childId = randomUUID();
    try {
      assert.equal(
        upgraded.db.prepare('PRAGMA user_version').get()?.user_version,
        LATEST_SCHEMA_VERSION,
      );
      assert.equal(upgraded.get('sessions', id).title, 'Original');
      assert.deepEqual(upgraded.sideChats.listHiddenSessionIds(), []);
      upgraded.transaction(() => {
        upgraded.put('sessions', {
          ...upgraded.get('sessions', id),
          id: childId,
          title: 'Side chat',
        });
        upgraded.sideChats.insert({
          sessionId: childId,
          parentSessionId: id,
          projectId,
          mode: 'discussion',
          contextState: 'ready',
          createdAt: at,
          anchorMessageId: null,
          promoted: false,
          requestedAnchorMessageId: null,
          empty: false,
          routeKey: 'fixture',
          seed: { version: 1, history: [{ role: 'user', text: 'Frozen' }], toolReceipts: [] },
        });
      });
    } finally {
      upgraded.close();
    }
    const reopened = new Store(data);
    try {
      assert.equal(reopened.sideChats.get(childId)?.seed.history[0]?.text, 'Frozen');
      assert.deepEqual(reopened.sideChats.listHiddenSessionIds(), [childId]);
      reopened.assertForeignKeyIntegrity();
    } finally {
      reopened.close();
    }
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});

test(
  'explicit side chat project selects its own history and UI list, never the legacy project field',
  linux,
  async (t) => {
    const { app, config, parent, request } = await fixture(t);
    const source = parent();
    const other = parent();
    assert.ok(source.projectId && other.projectId);
    app.store.projectSessionRefs.attach(other.projectId, source.id, at);
    const send = (text: string, projectId: string) => {
      const run = app.store.put(
        'runs',
        runFor(source, config, {
          projectId,
          runScope: { kind: 'workspace', projectId, worktreeId: null },
        }),
      );
      return app.store.put('messages', {
        id: randomUUID(),
        sessionId: source.id,
        runId: run.id,
        role: 'user',
        text,
        createdAt: at,
      });
    };
    send('PRIMARY PROJECT HISTORY', source.projectId);
    const chosen = send('SELECTED PROJECT HISTORY', other.projectId);
    const id = randomUUID();
    const endpoint = sidePath(source.id);
    assert.equal((await request(endpoint, 'POST', { idempotencyKey: id })).status, 409);
    const created = await request(endpoint, 'POST', {
      idempotencyKey: id,
      projectId: other.projectId,
      anchorMessageId: chosen.id,
    });
    assert.equal(created.status, 201, await created.clone().text());
    assert.equal(app.store.sideChats.get(id)?.projectId, other.projectId);
    assert.deepEqual(
      app.store.sideChats.get(id)?.seed.history.map(({ text }) => text),
      ['SELECTED PROJECT HISTORY'],
    );
    assert.deepEqual(
      threadsEnvelope.parse(
        await (await request(`${endpoint}?projectId=${source.projectId}`)).json(),
      ).threads,
      [],
    );
    assert.equal(
      threadsEnvelope.parse(
        await (await request(`${endpoint}?projectId=${other.projectId}`)).json(),
      ).threads[0]?.sessionId,
      id,
    );
    app.store.projectSessionRefs.detach(other.projectId, source.id);
    assert.equal(
      (await request(sidePath(source.id, id), 'PATCH', { mode: 'project' })).status,
      409,
    );
  },
);
