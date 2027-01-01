/**
 * @file 验证 v43 子任务身份快照的升级、幂等冲突与恢复。
 * @implementation 在临时文件库逐版构建 v42，覆盖升级前备份、迁移回滚、旧行、重开、事件、模拟降级与父记录级联。
 * @updated 2027-01-02T00:58:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { openWorkbenchDatabase } from '#server/db/connection.js';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import type { Subagent } from '#shared/run/subagents.js';
import { emptyDraft } from '#shared/types.js';

const at = '2026-12-31T10:00:00.000Z';
const legacy: Subagent = {
  id: 'old',
  runId: 'r',
  sessionId: 's',
  kind: 'worker',
  title: 'Review',
  status: 'running',
  summary: null,
  startedAt: at,
  endedAt: null,
};
const identity = {
  agentType: 'review-api',
  displayName: '接口审查',
  roleVersion: 'rev-1',
  roleSource: 'project',
};
const task = { ...legacy, id: 'current', ...identity };

function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-subagent-identity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function seed(repos: Store['repos']) {
  repos.documents.put('sessions', {
    id: 's',
    projectId: null,
    title: 'Test',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: emptyDraft(),
  });
  repos.documents.put('runs', {
    id: 'r',
    sessionId: 's',
    projectId: null,
    prompt: 'Test',
    mode: 'readonly',
    status: 'completed',
    createdAt: at,
    startedAt: at,
    endedAt: at,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'http://127.0.0.1:1', model: 'test', maxTurns: 1, timeoutMs: 1000 },
  });
}

test('v43 rolls back atomically, upgrades real v42 rows and omits absent identity keys', async (t) => {
  const dir = temporary(t);
  const conn = openWorkbenchDatabase(join(dir, 'atelier.sqlite'));
  try {
    conn.configurePragmas();
    for (const step of conn.migrations) if (step.version <= 41) conn.writeTransaction(step.apply);
    assert.equal(conn.readUserVersion(), 41);
    seed(conn.repos);
    conn.db
      .prepare(`INSERT INTO subagents (id, run_id, session_id, kind, title, status, started_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(legacy.id, 'r', 's', legacy.kind, legacy.title, 'running', at);
    const transcript = conn.migrations.find((step) => step.version === 42);
    assert.ok(transcript);
    conn.writeTransaction(transcript.apply);
    assert.equal(conn.readUserVersion(), 42);
    const columns = () => conn.db.prepare('PRAGMA table_info(subagents)').all();
    const before = columns();
    const upgrade = conn.migrations.find((step) => step.version === 43);
    assert.ok(upgrade);
    assert.throws(
      () =>
        conn.writeTransaction(() => {
          upgrade.apply();
          assert.equal(conn.readUserVersion(), 43);
          throw new Error('abort upgrade');
        }),
      /abort upgrade/,
    );
    assert.equal(conn.readUserVersion(), 42);
    assert.deepEqual(columns(), before);
  } finally {
    conn.db.close();
  }
  const store = await Store.openRuntime(dir);
  try {
    assert.equal(
      store.db.prepare('PRAGMA user_version').get()?.user_version,
      LATEST_SCHEMA_VERSION,
    );
    store.startSubagent(legacy);
    assert.deepEqual(store.history('s'), []);
    assert.deepEqual(store.sessionSnapshots.read('s').subagents, [legacy]);
    assert.throws(() => store.startSubagent({ ...legacy, ...identity }), {
      code: 'SUBAGENT_CONFLICT',
    });
    store.finishSubagent('old', 'r', 'completed', 'ok');
    const [done] = store.sessionSnapshots.read('s').subagents;
    assert.ok(done?.endedAt);
    assert.deepEqual(done, {
      ...legacy,
      status: 'completed',
      summary: 'ok',
      endedAt: done.endedAt,
    });
    assert.deepEqual(store.history('s')[0]?.payload.subagent, done);
    const backups = readdirSync(dir).filter((name) =>
      name.startsWith(`before-v${LATEST_SCHEMA_VERSION}-`),
    );
    assert.equal(backups.length, 1);
    const original = openWorkbenchDatabase(join(dir, backups[0] ?? '', 'atelier.sqlite'));
    try {
      assert.equal(original.readUserVersion(), 42);
      assert.equal(
        original.db.prepare('SELECT status FROM subagents WHERE id = ?').get(legacy.id)?.status,
        'running',
      );
      assert.equal(original.db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
    } finally {
      original.db.close();
    }
    store.assertForeignKeyIntegrity();
    assert.equal(store.db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
  } finally {
    store.close();
  }
});

test('identity is immutable across retries, completion, reopening and interrupted recovery', (t) => {
  const dir = temporary(t);
  const partial = { ...legacy, id: 'partial', agentType: identity.agentType };
  const store = new Store(dir);
  try {
    store.transaction(() => seed(store.repos));
    store.startSubagent(task);
    store.startSubagent(task);
    for (const key of Object.keys(identity)) {
      assert.throws(() => store.startSubagent({ ...task, [key]: 'changed' }), {
        code: 'SUBAGENT_CONFLICT',
      });
      assert.throws(() => store.startSubagent({ ...task, [key]: undefined }), {
        code: 'SUBAGENT_CONFLICT',
      });
    }
    assert.deepEqual(
      store.history('s').map((event) => event.payload.subagent),
      [task],
    );
    store.startSubagent(partial);
    store.finishSubagent(partial.id, 'r', 'completed', 'ok');
  } finally {
    store.close();
  }
  const reopened = new Store(dir);
  try {
    const [active, done] = reopened.sessionSnapshots.read('s').subagents;
    assert.deepEqual(active, task);
    assert.ok(done?.endedAt);
    assert.deepEqual(done, {
      ...partial,
      status: 'completed',
      summary: 'ok',
      endedAt: done.endedAt,
    });
    reopened.recover();
    reopened.recover();
    reopened.startSubagent(task);
    const [interrupted, retained] = reopened.sessionSnapshots.read('s').subagents;
    assert.ok(interrupted?.endedAt);
    assert.deepEqual(interrupted, { ...task, status: 'interrupted', endedAt: interrupted.endedAt });
    assert.deepEqual(retained, done);
    assert.deepEqual(
      reopened.history('s').map((event) => event.payload.subagent),
      [task, partial, done, interrupted],
    );
  } finally {
    reopened.close();
  }
});

test('v43 tolerates a reset version with identity columns intact and retains both cascades', (t) => {
  const dir = temporary(t);
  const store = new Store(dir);
  try {
    store.transaction(() => seed(store.repos));
    store.startSubagent(task);
    store.put('runs', { ...store.get('runs', 'r'), id: 'second' });
    store.startSubagent({ ...task, id: 'other', runId: 'second' });
    store.db.exec('PRAGMA user_version = 42');
  } finally {
    store.close();
  }
  const reopened = new Store(dir);
  try {
    assert.equal(
      reopened.db.prepare('PRAGMA user_version').get()?.user_version,
      LATEST_SCHEMA_VERSION,
    );
    reopened.delete('runs', 'second');
    assert.deepEqual(reopened.sessionSnapshots.read('s').subagents, [task]);
    reopened.delete('sessions', 's');
    assert.deepEqual(reopened.db.prepare('SELECT id FROM subagents').all(), []);
    reopened.assertForeignKeyIntegrity();
  } finally {
    reopened.close();
  }
});
