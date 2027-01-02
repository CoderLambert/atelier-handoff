/**
 * @file 验证项目学习 v37 迁移、版本条件写入和项目数据隔离。
 * @implementation 在隔离文件数据库重放升级与中断，双连接验证共享配额、删除及过期写入，直接构造损坏记录验证读取边界。
 * @updated 2027-01-02T11:25:00+08:00
 */
import { createMemoryLearning } from '#server/modules/memory/learning/service.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '#server/db/connection.js';
import { Store } from '#server/store.js';
import { now } from '#shared/errors.js';
import { emptyLearningState, type LearningState } from '#shared/memory/learning.js';
import { RUNTIME_MIGRATIONS } from '../../scripts/linux/release-manifest.mjs';

function project(root: string, id: string) {
  return { id, name: id, path: join(root, id), branch: '', available: true, createdAt: now() };
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-learning-store-'));
  const opened: Store[] = [];
  t.after(() => {
    for (const store of opened) store.close();
    rmSync(root, { recursive: true, force: true });
  });
  function open() {
    const store = new Store(root);
    opened.push(store);
    return store;
  }
  return { root, open };
}

test('v37 is a fixed release resource', () => {
  assert.ok(RUNTIME_MIGRATIONS.includes('server/db/migrations/0037-memory-learning.sql'));
});

test('v36 can reopen after an interrupted upgrade without losing project preferences', (t) => {
  const { root, open } = fixture(t);
  const db = openWorkbenchDatabase(join(root, 'atelier.sqlite'));
  const existing = project(root, 'existing');
  try {
    db.configurePragmas();
    for (const migration of db.migrations) {
      if (migration.version <= 36) db.writeTransaction(migration.apply);
    }
    assert.equal(db.readUserVersion(), 36);
    db.writeTransaction(() => {
      db.repos.documents.put('projects', existing);
      assert.equal(db.repos.personalMemory.changeChoices(0, ['english']), true);
      assert.equal(db.repos.personalMemory.changeProject(existing.id, 0, false), true);
    });
    const migration = db.migrations.find((m) => m.version === 37);
    assert.ok(migration, 'v37 migration is registered');
    assert.throws(
      () =>
        db.writeTransaction(() => {
          migration.apply();
          assert.equal(db.readUserVersion(), 37);
          throw new Error('interrupted');
        }),
      /interrupted/,
    );
    assert.equal(db.readUserVersion(), 36);
    assert.deepEqual(
      db.db.prepare("SELECT name FROM sqlite_schema WHERE name='memory_learning'").all(),
      [],
    );
  } finally {
    db.db.close();
  }
  const store = open();
  assert.deepEqual(store.db.prepare('PRAGMA user_version').get(), {
    user_version: LATEST_SCHEMA_VERSION,
  });
  assert.deepEqual(store.get('projects', existing.id), existing);
  assert.deepEqual(store.repos.memoryLearning.read(existing.id), emptyLearningState());
  assert.deepEqual(store.repos.personalMemory.read(existing.id), {
    revision: 1,
    choices: ['english'],
    projectRevision: 1,
    enabled: false,
  });
  assert.deepEqual(store.db.prepare('PRAGMA foreign_key_check').all(), []);
});

const first: LearningState = {
  ...emptyLearningState(),
  revision: 1,
  choices: ['english'],
  route: 'a'.repeat(64),
  requests: ['b'.repeat(64)],
  evidence: [
    { session: 'c'.repeat(64), at: 100, choice: 'concise', signal: 'routine', explicit: false },
  ],
};
function seeded(t: TestContext) {
  const { root, open } = fixture(t);
  const store = open();
  for (const id of ['p', 'q']) store.put('projects', project(root, id));
  const repo = store.repos.memoryLearning;
  const write = (id: string, next: LearningState) => store.transaction(() => repo.write(id, next));
  return { store, repo, write, open };
}

test('fresh and missing projects, replayed DDL and cascade deletion stay isolated', (t) => {
  const { store, repo, write } = seeded(t);
  assert.equal(repo.read('missing'), null);
  assert.equal(write('missing', first), false);
  assert.deepEqual(repo.read('p'), emptyLearningState());
  assert.equal(write('p', emptyLearningState()), false);
  assert.equal(write('p', first), true);
  assert.deepEqual(repo.read('q'), emptyLearningState());
  assert.equal(write('q', { ...first, choices: ['chinese'] }), true);
  const connection = openWorkbenchDatabase(join(store.directory, 'atelier.sqlite'));
  try {
    const migration = connection.migrations.find((m) => m.version === 37);
    assert.ok(migration);
    connection.writeTransaction(migration.apply);
    assert.deepEqual(connection.repos.memoryLearning.read('p'), first);
    connection.assertForeignKeyIntegrity();
  } finally {
    connection.db.close();
  }
  store.delete('projects', 'q');
  assert.equal(repo.read('q'), null);
  store.put('projects', project(store.directory, 'q'));
  assert.deepEqual(repo.read('q'), emptyLearningState());
  assert.deepEqual(repo.read('p'), first);
});

test('two connections cannot overwrite newer settings, replay an insert, or jump revisions', (t) => {
  const { repo, write, open } = seeded(t);
  const other = open();
  const second = other.repos.memoryLearning;
  assert.deepEqual(second.read('p'), emptyLearningState());
  assert.equal(write('p', { ...first, revision: 2 }), false);
  assert.equal(write('p', first), true);
  assert.equal(
    other.transaction(() => second.write('p', { ...first, choices: [] })),
    false,
  );
  assert.deepEqual(second.read('p'), first);
  const changed = { ...first, revision: 2, route: null };
  assert.equal(
    other.transaction(() => second.write('p', changed)),
    true,
  );
  assert.equal(write('p', { ...first, revision: 2, choices: ['detailed'] }), false);
  assert.equal(write('p', { ...first, revision: 4 }), false);
  assert.deepEqual(repo.read('p'), changed);
});

test('a failed caller transaction rolls back both the insert and the subsequent reservation', (t) => {
  const { store, repo, write, open } = seeded(t);
  const other = open();
  assert.throws(
    () =>
      store.transaction(() => {
        assert.equal(repo.write('p', first), true);
        assert.equal(repo.write('p', { ...first, revision: 2, requests: ['d'.repeat(64)] }), true);
        assert.deepEqual(other.repos.memoryLearning.read('p'), emptyLearningState());
        throw new Error('interrupted');
      }),
    /interrupted/,
  );
  assert.deepEqual(repo.read('p'), emptyLearningState());
  assert.equal(write('p', first), true);
  assert.deepEqual(other.repos.memoryLearning.read('p'), first);
});

test('rejects invalid writes and never treats damaged data as a fresh learning budget', (t) => {
  const { store, repo, write } = seeded(t);
  const injected = { ...first, rawMessage: 'private request' };
  assert.throws(() => write('p', injected));
  assert.throws(() => write('p', { ...first, choices: ['english', 'chinese'] }));
  assert.throws(() =>
    write('p', { ...first, requests: Array.from({ length: 5 }, () => 'e'.repeat(64)) }),
  );
  assert.deepEqual(repo.read('p'), emptyLearningState());
  assert.equal(write('p', first), true);
  const tamper = store.db.prepare(
    "UPDATE memory_learning SET state_json = ? WHERE project_id = 'p'",
  );
  assert.throws(() => tamper.run('not JSON'));
  assert.throws(() => tamper.run(JSON.stringify({ ...first, revision: 2 })));
  assert.throws(() => tamper.run(JSON.stringify({ ...first, rawMessage: '中'.repeat(8192) })));
  tamper.run(JSON.stringify(injected));
  assert.throws(() => repo.read('p'), { message: 'Invalid stored memory learning state.' });
});

test('the maximum evidence, suppression and request windows fit in a bounded row', (t) => {
  const { repo, write } = seeded(t);
  const at = Number.MAX_SAFE_INTEGER;
  const key = 'd'.repeat(64);
  const largest: LearningState = {
    ...first,
    since: at,
    version: at,
    day: at,
    choices: ['chinese', 'detailed', 'conclusion', 'plan', 'research', 'visuals', 'noRepeat'],
    requests: Array.from({ length: 4 }, () => key),
    recent: Array.from({ length: 32 }, () => ({ key, at })),
    ignored: Array.from({ length: 9 }, () => ({ choice: 'conclusion', until: at })),
    evidence: Array.from({ length: 36 }, () => ({
      choice: 'conclusion',
      signal: 'correction',
      explicit: false,
      session: key,
      at,
    })),
  };
  assert.equal(write('p', largest), true);
  assert.deepEqual(repo.read('p'), largest);
});

test('two runtime connections share quota and cannot restore a deleted project from a late answer', async (t) => {
  const { root, open } = fixture(t);
  const a = open(),
    b = open();
  a.put('projects', project(root, 'p'));
  let calls = 0;
  const bind = (store: Store) =>
    createMemoryLearning(
      store.repos.memoryLearning,
      () => [],
      () => ({
        model: 'test',
        route: 'test',
        send: async () => {
          if (++calls === 4) b.delete('projects', 'p');
          return { choice: 'english', signal: 'request', confidence: 1, explicit: true };
        },
      }),
      Date.now,
      8000,
      (fn) => store.transaction(fn),
    );
  const first = bind(a),
    second = bind(b);
  const route = first.read('p').route;
  assert.ok(route);
  first.apply('p', { action: 'enable', route, confirmed: true, revision: 0 });
  for (let i = 0; i < 4; i++) {
    const engine = i % 2 ? second : first;
    assert.equal(engine.read('p').remaining, 4 - i);
    await engine.observe(
      'p',
      { text: '以后用英文', session: String(i), created: Date.now(), current: () => true },
      new AbortController().signal,
    );
  }
  assert.equal(calls, 4);
  assert.equal(a.repos.memoryLearning.read('p'), null);
});
