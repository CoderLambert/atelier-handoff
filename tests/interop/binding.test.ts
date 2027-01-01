/**
 * @file 验证原生会话与委派迁移的隔离、回滚、备份恢复和重开行为。
 * @implementation 在临时数据根验证 v39/v40 升级至当前版本与预升级备份、失败回滚、线程唯一性、双连接认领、消息归属及凭据隔离，并用 SIGKILL 验证在途委派重启后不重派。
 * @updated 2027-01-01T17:15:00+08:00
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '#server/db/connection.js';
import { backupWorkspaceDatabase } from '#server/db/maintenance/workspace-backup.js';
import { Store } from '#server/store.js';
import { registerSecretSource } from '#server/infra/tools/secret-redaction.js';
import { emptyDraft, now } from '#shared/types.js';
import { RUNTIME_MIGRATIONS } from '../../scripts/linux/release-manifest.mjs';

function tempRoot(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-interop-storage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function session(id: string, projectId = 'project') {
  return {
    id,
    projectId,
    title: 'Legacy',
    status: 'active' as const,
    sdkSessionId: 'legacy-thread',
    draft: emptyDraft(),
    createdAt: now(),
    updatedAt: now(),
  };
}

test('v39 backup restores legacy sessions, interrupted migration rolls back, release ships SQL', async (t) => {
  const root = tempRoot(t);
  const file = join(root, 'atelier.sqlite');
  const restored = join(root, 'restored');
  mkdirSync(restored);
  const old = openWorkbenchDatabase(file);
  const legacy = session('source');
  try {
    old.configurePragmas();
    for (const m of old.migrations) if (m.version <= 39) old.writeTransaction(m.apply);
    old.repos.documents.put('projects', {
      id: 'project',
      name: 'Project',
      path: root,
      branch: '',
      available: true,
      createdAt: now(),
    });
    old.repos.documents.put('sessions', legacy);
    assert.equal(
      await backupWorkspaceDatabase(file, join(restored, 'atelier.sqlite'), LATEST_SCHEMA_VERSION),
      39,
    );
    const upgrade = old.migrations.find((m) => m.version === 40);
    assert.ok(upgrade, 'missing interop migration');
    assert.throws(
      () =>
        old.writeTransaction(() => {
          upgrade.apply();
          assert.equal(old.readUserVersion(), 40);
          throw new Error('simulated interruption');
        }),
      /simulated interruption/,
    );
    assert.equal(old.readUserVersion(), 39);
    assert.equal(
      old.db.prepare("SELECT name FROM sqlite_schema WHERE name='interop_bindings'").get(),
      undefined,
    );
  } finally {
    old.db.close();
  }
  assert.ok(RUNTIME_MIGRATIONS.includes('server/db/migrations/0040-interop.sql'));
  for (const dir of [root, restored]) {
    const store = new Store(dir);
    try {
      assert.deepEqual(store.get('sessions', legacy.id), legacy);
      assert.equal(store.interop.binding(legacy.id), undefined);
      store.assertForeignKeyIntegrity();
      assert.equal(
        store.db.prepare('PRAGMA user_version').get()?.user_version,
        LATEST_SCHEMA_VERSION,
      );
    } finally {
      store.close();
    }
  }
});

function seed(store: Store) {
  store.put('projects', {
    id: 'project',
    name: 'Project',
    path: store.directory,
    branch: '',
    available: true,
    createdAt: now(),
  });
  for (const id of ['a', 'b', 'c']) store.put('sessions', { ...session(id), sdkSessionId: null });
}
function initial(sessionId: string) {
  return {
    sessionId,
    engine: 'codex',
    profileId: 'local',
    scope: { kind: 'workspace', projectId: 'project', worktreeId: null },
    nativeSessionId: null,
    generation: 0,
  } as const;
}

test('only a current scoped generation may own a native thread, even across connections', (t) => {
  const root = tempRoot(t);
  const one = new Store(root);
  const two = new Store(root);
  try {
    seed(one);
    const a = one.interop;
    const b = two.interop;
    const first = initial('a');
    assert.equal(a.createBinding(first), true);
    assert.equal(b.createBinding(first), false);
    assert.equal(b.createBinding({ ...first, engine: 'acp' }), false);
    assert.deepEqual(b.binding('a'), first);
    assert.deepEqual(a.advanceBinding('a', 0), { ...first, generation: 1 });
    assert.equal(b.advanceBinding('a', 0), undefined);
    assert.equal(b.attachThread('a', 0, 'stale'), false);
    assert.equal(a.attachThread('a', 1, 'thread-1'), true);
    assert.equal(a.attachThread('a', 1, 'thread-1'), true);
    assert.equal(a.attachThread('a', 1, 'other'), false);
    assert.equal(b.createBinding({ ...initial('b'), nativeSessionId: 'thread-1' }), false);
    assert.equal(b.createBinding(initial('b')), true);
    assert.equal(b.attachThread('b', 0, 'thread-1'), false);
    assert.equal(a.binding('b')?.nativeSessionId, null);
    assert.throws(() => a.createBinding({ ...initial('c'), credentials: 'secret-token-fixture' }));
    assert.equal(a.createBinding({ ...initial('c'), scope: { kind: 'workspace_free' } }), false);
    assert.equal(
      a.createBinding({ ...initial('c'), scope: { ...first.scope, worktreeId: 'fake' } }),
      false,
    );
    assert.equal(a.binding('c'), undefined);
    one.delete('sessions', 'a');
    assert.equal(b.binding('a'), undefined);
    assert.equal(b.attachThread('b', 0, 'thread-1'), true);
    two.assertForeignKeyIntegrity();
  } finally {
    one.close();
    two.close();
  }
  const reopened = new Store(root);
  try {
    assert.equal(reopened.interop.binding('b')?.nativeSessionId, 'thread-1');
    assert.equal(reopened.interop.binding('a'), undefined);
  } finally {
    reopened.close();
  }
});

test('runtime opening a v39 database preserves a private restorable snapshot exactly once', async (t) => {
  const root = tempRoot(t);
  const old = openWorkbenchDatabase(join(root, 'atelier.sqlite'));
  try {
    old.configurePragmas();
    for (const migration of old.migrations)
      if (migration.version <= 39) old.writeTransaction(migration.apply);
    old.repos.documents.put('projects', {
      id: 'project',
      name: 'Original',
      path: root,
      branch: '',
      available: true,
      createdAt: now(),
    });
  } finally {
    old.db.close();
  }
  const current = await Store.openRuntime(root);
  try {
    current.update('projects', 'project', { name: 'Modified' });
  } finally {
    current.close();
  }
  (await Store.openRuntime(root)).close();
  const backups = readdirSync(root).filter((f) =>
    f.startsWith(`before-v${LATEST_SCHEMA_VERSION}-`),
  );
  assert.equal(backups.length, 1);
  const backup = join(root, backups[0] ?? '');
  assert.equal(statSync(backup).mode & 0o077, 0);
  const original = openWorkbenchDatabase(join(backup, 'atelier.sqlite'));
  try {
    assert.equal(original.readUserVersion(), 39);
    assert.equal(original.repos.documents.get('projects', 'project').name, 'Original');
  } finally {
    original.db.close();
  }
});

const owner = {
  projectId: 'project',
  taskId: 'task',
  parentRunId: 'parent',
  sourceSessionId: 'a',
  targetSessionId: 'b',
  sourceGeneration: 0,
  targetGeneration: 0,
};
const request = {
  projectId: 'project',
  taskId: 'task',
  messageId: 'one',
  from: { sessionId: 'a', engine: 'codex' },
  to: { sessionId: 'b', engine: 'claude' },
  summary: 'review',
  requestedTools: ['read'],
  artifactIds: [],
  deadline: '2099-01-01T00:00:00Z',
};
const reply = { ...request, from: request.to, to: request.from, summary: 'ack', replyTo: 'one' };

function setupDelegation(root: string) {
  const store = new Store(root);
  seed(store);
  const repo = store.interop;
  assert.ok(repo.createBinding(initial('a')));
  assert.ok(repo.createBinding({ ...initial('b'), engine: 'claude' }));
  assert.ok(repo.createBinding(initial('c')));
  store.put('runs', {
    id: 'parent',
    sessionId: 'a',
    projectId: 'project',
    prompt: 'Review',
    status: 'running',
    mode: 'readonly',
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
    config: store.config(),
  });
  return store;
}

test('delegation and inbox claims are atomic, scoped and replay-safe across connections', (t) => {
  const root = tempRoot(t);
  const one = setupDelegation(root);
  const two = new Store(root);
  try {
    const a = one.interop;
    const b = two.interop;
    assert.equal(a.createDelegation(owner, request), 'created');
    assert.equal(b.createDelegation(owner, request), 'duplicate');
    assert.equal(b.createDelegation(owner, { ...request, summary: 'changed' }), 'conflict');
    const other = { ...owner, taskId: 'task2' };
    const second = { ...request, taskId: other.taskId };
    assert.equal(b.createDelegation(other, second), 'conflict');
    assert.equal(a.delegation(other), undefined);
    assert.equal(b.createDelegation(other, { ...second, messageId: 'two' }), 'created');
    assert.equal(a.startDelegation(owner), false);
    assert.throws(
      () =>
        one.transaction(() => {
          assert.deepEqual(a.claimDelegation(owner), request);
          throw new Error('rollback claim');
        }),
      /rollback claim/,
    );
    assert.equal(b.delegation(owner)?.status, 'queued');
    assert.deepEqual(b.claimDelegation(owner), request);
    assert.equal(a.claimDelegation(owner), undefined);
    assert.equal(b.delegation(owner)?.status, 'accepted');
    assert.equal(a.startDelegation(owner), true);
    assert.equal(b.startDelegation(owner), false);
    assert.equal(a.sendMessage(owner, 'b', { ...reply, replyTo: 'two' }), 'rejected');
    assert.equal(
      a.sendMessage(owner, 'b', { ...reply, from: { sessionId: 'c', engine: 'codex' } }),
      'rejected',
    );

    assert.equal(a.sendMessage(owner, 'a', reply), 'rejected');
    assert.equal(a.sendMessage(owner, 'b', reply), 'created');
    assert.equal(b.sendMessage(owner, 'b', reply), 'duplicate');
    assert.equal(a.sendMessage(owner, 'b', { ...reply, summary: 'changed' }), 'conflict');
    assert.equal(a.sendMessage(owner, 'b', { ...reply, messageId: 'three' }), 'created');
    const [first] = b.inbox(owner, 'a', 0, 1);
    assert.ok(first);
    assert.deepEqual(first.envelope, reply);
    assert.deepEqual(a.inbox(owner, 'c'), []);
    assert.equal(a.inbox(owner, 'a', first.seq)[0]?.envelope.messageId, 'three');
    assert.equal(a.claimMessage(owner, 'b', first.seq), undefined);
    assert.deepEqual(a.claimMessage(owner, 'a', first.seq), reply);
    assert.equal(b.claimMessage(owner, 'a', first.seq), undefined);
    const result = { status: 'completed', resultRef: 'artifact-1' };
    assert.equal(a.finishDelegation(owner, result), true);
    const finished = b.delegation(owner);
    assert.equal(finished?.status, 'completed');
    assert.equal(finished?.resultRef, 'artifact-1');
    assert.equal(b.finishDelegation(owner, result), true);
    assert.equal(a.finishDelegation(owner, { ...result, resultRef: 'other' }), false);
    assert.equal(a.finishDelegation(owner, { status: 'failed' }), false);
    assert.equal(a.sendMessage(owner, 'b', { ...reply, messageId: 'late' }), 'rejected');
    assert.deepEqual(a.delegation(owner), finished);
    one.delete('sessions', 'a');
    assert.equal(b.delegation(owner), undefined);
    assert.equal(two.db.prepare('SELECT count(*) AS n FROM interop_messages').get()?.n, 0);
    two.assertForeignKeyIntegrity();
  } finally {
    one.close();
    two.close();
  }
});

test('stale actors, forged parents, project drift and ineligible sessions cannot deliver', (t) => {
  const store = setupDelegation(tempRoot(t));
  try {
    const r = store.interop;
    assert.equal(r.createDelegation({ ...owner, parentRunId: 'missing' }, request), 'rejected');
    assert.equal(
      r.createDelegation(owner, { ...request, to: { ...request.to, engine: 'acp' } }),
      'rejected',
    );
    assert.equal(
      r.createDelegation(owner, { ...request, deadline: '2020-01-01T00:00:00Z' }),
      'rejected',
    );
    assert.equal(r.createDelegation(owner, { ...request, replyTo: 'missing' }), 'rejected');
    assert.equal(r.createDelegation(owner, request), 'created');
    assert.equal(r.delegation({ ...owner, sourceSessionId: 'c' }), undefined);
    store.update('sessions', 'b', { projectId: 'other' });
    assert.deepEqual(r.inbox(owner, 'b'), []);
    assert.equal(r.claimDelegation(owner), undefined);
    store.update('sessions', 'b', { projectId: 'project', status: 'archived' });
    assert.equal(r.claimDelegation(owner), undefined);
    store.update('sessions', 'b', { status: 'active' });
    assert.deepEqual(r.claimDelegation(owner), request);
    assert.ok(r.advanceBinding('b', 0));
    assert.equal(r.startDelegation(owner), false);
    assert.equal(r.startDelegation({ ...owner, targetGeneration: 1 }), false);
    assert.equal(r.sendMessage(owner, 'b', reply), 'rejected');
    assert.equal(r.finishDelegation(owner, { status: 'failed' }), false);
  } finally {
    store.close();
  }
});

test('runtime recovery never redispatches accepted or running effects, terminal states remain stable', (t) => {
  const root = tempRoot(t);
  const store = setupDelegation(root);
  const running = { ...owner, taskId: 'running' };
  const cancelled = { ...owner, taskId: 'cancelled' };
  try {
    for (const key of [owner, running, cancelled]) {
      assert.equal(
        store.interop.createDelegation(key, {
          ...request,
          taskId: key.taskId,
          messageId: key.taskId,
        }),
        'created',
      );
    }
    assert.ok(
      store.interop.finishDelegation(cancelled, {
        status: 'cancelled',
        cancelReason: 'parent_cancelled',
      }),
    );
  } finally {
    store.close();
  }
  const child = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '--eval',
      `
    import assert from 'node:assert/strict';
    import {Store} from '#server/store.js';
    const [root, queued, running] = process.argv.slice(1);
    const repo = new Store(root).interop;
    assert.ok(repo.claimDelegation(JSON.parse(queued)));
    assert.ok(repo.claimDelegation(JSON.parse(running)));
    assert.ok(repo.startDelegation(JSON.parse(running)));
    process.kill(process.pid,'SIGKILL');
  `,
      root,
      JSON.stringify(owner),
      JSON.stringify(running),
    ],
    { encoding: 'utf8', timeout: 15000 },
  );
  assert.equal(child.signal, 'SIGKILL', child.stderr);
  const reopened = new Store(root);
  try {
    reopened.recover();
    const r = reopened.interop;
    assert.equal(r.recoverInterrupted(), 0);
    const filter = { projectId: 'project', targetSessionId: 'b', status: 'uncertain' } as const;
    const [first] = r.listDelegations(filter, '', 1);
    assert.ok(first);
    assert.deepEqual(first.owner, running);
    assert.deepEqual(
      r.listDelegations(filter, first.owner.taskId).map((entry) => entry.owner),
      [owner],
    );
    assert.deepEqual(r.listDelegations({ ...filter, projectId: 'wrong' }), []);
    assert.equal(
      r.listDelegations({
        projectId: 'project',
        sourceSessionId: 'a',
        parentRunId: 'parent',
        status: 'cancelled',
      }).length,
      1,
    );
    for (const key of [owner, running]) {
      assert.equal(r.delegation(key)?.status, 'uncertain');
      assert.equal(r.claimDelegation(key), undefined);
      assert.equal(r.finishDelegation(key, { status: 'completed' }), false);
    }
    assert.equal(r.delegation(cancelled)?.cancelReason, 'parent_cancelled');
  } finally {
    reopened.close();
  }
});

test('credentials, oversized messages and corrupt envelope ownership fail closed without echo', (t) => {
  const store = setupDelegation(tempRoot(t));
  const secret = 'protected-Fixture-v40';
  const unregister = registerSecretSource(() => [secret]);
  try {
    const r = store.interop;
    for (const attempt of [
      () => r.createBinding({ ...initial('c'), profileId: secret }),
      () => r.attachThread('a', 0, secret),
      () => r.createDelegation(owner, { ...request, summary: secret }),
      () => r.createDelegation(owner, { ...request, credentials: secret }),
      () => r.createDelegation(owner, { ...request, summary: '令'.repeat(22000) }),
      () => r.createDelegation(owner, { ...request, summary: 'Bearer xxxxxxxx' }),
    ])
      assert.throws(attempt, (error) => !String(error).includes(secret));
    assert.equal(r.delegation(owner), undefined);
    assert.equal(r.createDelegation(owner, request), 'created');
    assert.throws(() => r.finishDelegation(owner, { status: 'cancelled', cancelReason: secret }));
    assert.equal(
      store.db
        .prepare('SELECT count(*) AS n FROM interop_messages WHERE instr(envelope_json, ?)')
        .get(secret)?.n,
      0,
    );
    store.db
      .prepare('UPDATE interop_messages SET envelope_json=?')
      .run(JSON.stringify({ version: 1, envelope: { ...request, taskId: 'wrong' } }));
    assert.throws(() => r.claimDelegation(owner));
    assert.equal(r.delegation(owner)?.status, 'queued');
    assert.throws(() => r.inbox(owner, 'b'));
  } finally {
    unregister();
    store.close();
  }
});

test('Claude only binds the native thread already persisted by its own SDK session', (t) => {
  const store = new Store(tempRoot(t));
  try {
    seed(store);
    store.update('sessions', 'b', { sdkSessionId: 'legacy-thread' });
    const a = { ...initial('a'), engine: 'claude' };
    const b = { ...initial('b'), engine: 'claude', nativeSessionId: 'legacy-thread' };
    assert.equal(store.interop.createBinding({ ...a, nativeSessionId: 'legacy-thread' }), false);
    assert.ok(store.interop.createBinding(a));
    assert.equal(store.interop.attachThread('a', 0, 'legacy-thread'), false);
    assert.equal(store.interop.createBinding({ ...b, engine: 'codex' }), false);
    assert.ok(store.interop.createBinding(b));
    store.update('sessions', 'a', { sdkSessionId: 'new-thread' });
    assert.ok(store.interop.attachThread('a', 0, 'new-thread'));
    assert.equal(store.interop.binding('a')?.nativeSessionId, 'new-thread');
  } finally {
    store.close();
  }
});

test('an expired running delegation can be cancelled but cannot accept a late completion', (t) => {
  const store = setupDelegation(tempRoot(t));
  try {
    const repo = store.interop;
    assert.equal(repo.createDelegation(owner, request), 'created');
    assert.ok(repo.claimDelegation(owner));
    assert.ok(repo.startDelegation(owner));
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(request.deadline) });
    assert.equal(repo.finishDelegation(owner, { status: 'completed', resultRef: 'late' }), false);
    assert.equal(repo.sendMessage(owner, 'b', reply), 'rejected');
    assert.ok(repo.finishDelegation(owner, { status: 'cancelled', cancelReason: 'deadline' }));
    assert.equal(repo.delegation(owner)?.resultRef, null);
  } finally {
    store.close();
  }
});

test('v41 migrates owned v40 threads atomically and isolates new engine identities', (t) => {
  const root = tempRoot(t);
  const db = openWorkbenchDatabase(join(root, 'atelier.sqlite'));
  const old = { ...initial('a'), engine: 'acp' as const, nativeSessionId: 'original' };
  try {
    db.configurePragmas();
    for (const m of db.migrations) if (m.version <= 40) db.writeTransaction(m.apply);
    db.repos.documents.put('projects', {
      id: 'project',
      name: 'Project',
      path: root,
      branch: '',
      available: true,
      createdAt: now(),
    });
    for (const id of ['a', 'b', 'c'])
      db.repos.documents.put('sessions', { ...session(id), sdkSessionId: null });
    assert.equal(db.repos.interop.createBinding(old), true);
    const upgrade = db.migrations.find((m) => m.version === 41);
    assert.ok(upgrade);
    assert.throws(
      () =>
        db.writeTransaction(() => {
          upgrade.apply();
          assert.equal(db.readUserVersion(), 41);
          throw new Error('interrupted');
        }),
      /interrupted/,
    );
    assert.equal(db.readUserVersion(), 40);
    assert.deepEqual(db.repos.interop.binding('a'), old);
  } finally {
    db.db.close();
  }
  assert.ok(RUNTIME_MIGRATIONS.includes('server/db/migrations/0041-local-engines.sql'));
  const store = new Store(root);
  try {
    assert.deepEqual(store.interop.binding('a'), old);
    assert.equal(store.interop.createBinding({ ...old, sessionId: 'b' }), false);
    assert.equal(store.interop.createBinding({ ...old, sessionId: 'b', engine: 'opencode' }), true);
    assert.equal(store.interop.createBinding({ ...old, sessionId: 'c', engine: 'pi' }), true);
    store.assertForeignKeyIntegrity();
  } finally {
    store.close();
  }
});
