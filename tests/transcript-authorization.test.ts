/**
 * @file 验证影响会话时间线授权的关系写入在提交后唤醒客户端。
 * @implementation 使用 SQLite 和会话服务覆盖父引用、侧聊、工作树、回滚及独立仓储积压去重。
 * @updated 2027-01-01T13:30:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { registerSessionScopeProvider } from '#server/infra/store/scope-providers.js';
import { ticketScopeProvider } from '#server/modules/tickets/scope-plugin.js';
import { createTranscriptService } from '#server/modules/sessions/transcript/service.js';
import { Store } from '#server/store.js';
import { emptyDraft, now } from '#shared/types.js';

const denied = { code: 'SESSION_TRANSCRIPT_UNAVAILABLE' };
const authorizationChanged = z.strictObject({
  type: z.literal('transcript.authorization-changed'),
  payload: z.strictObject({ sessionId: z.string() }),
});

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-transcript-auth-'));
  const store = new Store(root);
  t.after(() => {
    try {
      store.assertForeignKeyIntegrity();
    } finally {
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
  const service = createTranscriptService(
    store,
    new FileRecords(store),
    new PermissionService(store),
  );
  const project = (name: string) =>
    store.put('projects', {
      id: randomUUID(),
      name,
      path: join(root, name),
      branch: 'main',
      available: true,
      createdAt: now(),
    });
  const session = (id: string, projectId: string | null) =>
    store.put('sessions', {
      id,
      projectId,
      title: id,
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
  const observe = () => {
    const notices: string[] = [];
    store.events.on('ephemeral', (event: unknown) => {
      const parsed = authorizationChanged.safeParse(event);
      if (parsed.success) notices.push(parsed.data.payload.sessionId);
    });
    return notices;
  };
  return { store, service, project, session, observe };
}

test('project revocation wakes parent and live child after the outer commit, never after rollback', (t) => {
  const { store, service, project, session, observe } = fixture(t);
  const { id: p } = project('p');
  const { id: parent } = session('parent', p);
  const { id: child } = session('child', p);
  const { id: unrelated } = session('unrelated', p);
  store.transaction(() => {
    store.projectSessionRefs.attach(p, parent, now());
    store.projectSessionRefs.attach(p, unrelated, now());
    store.sideChats.insert({
      sessionId: child,
      parentSessionId: parent,
      projectId: p,
      mode: 'discussion',
      createdAt: now(),
      anchorMessageId: null,
      contextState: 'none',
      promoted: false,
      empty: true,
      requestedAnchorMessageId: null,
      seed: { version: 1, history: [], toolReceipts: [] },
      routeKey: null,
    });
  });
  assert.equal(service.scope(child, p).projectId, p);
  const notices = observe();
  assert.throws(
    () =>
      store.transaction(() => {
        store.projectSessionRefs.detach(p, parent);
        assert.deepEqual(notices, []);
        throw new Error('fixture rollback');
      }),
    /fixture rollback/u,
  );
  assert.deepEqual(notices, []);
  assert.equal(service.scope(child, p).projectId, p);

  store.transaction(() => {
    store.transaction(() => {
      store.projectSessionRefs.detach(p, parent);
      store.projectSessionRefs.attach(p, parent, now());
      store.projectSessionRefs.detach(p, parent);
      store.event('fixture', parent, 'session.updated', {});
    });
    assert.deepEqual(notices, []);
  });
  assert.deepEqual(notices.toSorted(), [child, parent]);
  assert.throws(() => service.scope(parent, p), denied);
  assert.throws(() => service.scope(child, p), denied);
  assert.equal(service.scope(unrelated, p).projectId, p);
});

test('worktree binding switches the selected project and wakes the existing granted scope', (t) => {
  const { store, service, project, session, observe } = fixture(t);
  const alpha = project('alpha');
  const beta = project('beta');
  const target = session('shared', alpha.id);
  const treeId = randomUUID();
  store.transaction(() => {
    for (const { id } of [alpha, beta]) store.projectSessionRefs.attach(id, target.id, now());
    store.gitWorktrees.saveWorktree({
      id: treeId,
      projectId: beta.id,
      repositoryId: 'fixture',
      mode: 'linked',
      branch: 'main',
      directoryIdentity: null,
      adminIdentity: null,
      snapshotId: null,
      snapshotDigest: null,
      retained: null,
      rebuildable: [],
    });
  });
  assert.equal(service.scope(target.id, alpha.id).projectId, alpha.id);
  const notices = observe();
  store.transaction(() => store.gitWorktrees.bind(target.id, treeId));
  assert.deepEqual(notices, [target.id]);
  assert.throws(() => service.scope(target.id, alpha.id), denied);
  assert.equal(service.scope(target.id, beta.id).projectId, beta.id);
});

test('ticket membership revocation wakes a session without a project reference', (t) => {
  const { store, service, project, session, observe } = fixture(t);
  t.after(registerSessionScopeProvider(ticketScopeProvider));
  const p = project('p');
  const target = session('ticket-session', null);
  const ticketId = randomUUID();
  const stageId = randomUUID();
  const at = now();
  store.transaction(() => {
    store.tickets.saveTicket({
      id: ticketId,
      seq: 1,
      code: 'T-001',
      title: 'Ticket fixture',
      description: '',
      projectId: p.id,
      baseBranch: 'main',
      branch: 'ticket/001',
      useWorktree: false,
      worktreeId: null,
      worktreeCleaned: false,
      status: 'in_progress',
      attentionKind: null,
      skipPlan: false,
      sortOrder: 0,
      createdAt: at,
      updatedAt: at,
      archivedAt: null,
    });
    store.tickets.saveStage({
      id: stageId,
      ticketId,
      seq: 1,
      kind: 'plan',
      label: 'Plan',
      status: 'awaiting_gate',
      permissionTier: 'readonly',
      summary: null,
      feedback: null,
      sessionId: target.id,
      createdAt: at,
      updatedAt: at,
    });
    store.tickets.attachSession({
      ticketId,
      stageId,
      sessionId: target.id,
      projectId: p.id,
      worktreeId: null,
      role: 'primary',
      createdAt: at,
    });
  });
  assert.equal(service.scope(target.id, p.id).projectId, p.id);
  const notices = observe();
  store.transaction(() => store.tickets.detachSession(target.id));
  assert.deepEqual(notices, [target.id]);
  assert.throws(() => service.scope(target.id, p.id), denied);
});

test('out-of-transaction repository writes coalesce until drained and cannot retain deleted sessions', (t) => {
  const { store, project, session, observe } = fixture(t);
  const p = project('p');
  const saved = session('saved', p.id);
  const removed = session('removed', p.id);
  const notices = observe();
  for (let repeat = 0; repeat < 5; repeat += 1) {
    for (const { id } of [saved, removed]) {
      store.repos.projectSessionRefs.attach(p.id, id, now());
      store.repos.projectSessionRefs.detach(p.id, id);
    }
  }
  assert.deepEqual(notices, []);
  store.delete('sessions', removed.id);
  assert.deepEqual(notices, [saved.id]);
  store.transaction(() => {});
  assert.deepEqual(notices, [saved.id]);
});
