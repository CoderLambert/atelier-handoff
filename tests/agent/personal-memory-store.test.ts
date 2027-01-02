/**
 * @file 验证本机个人偏好迁移、双版本写入、项目作用域与数据边界。
 * @implementation 隔离真实 SQLite 库，在旧库迁移中断及第二项写入失败后核对完整回滚与重试结果。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '#server/db/connection.js';
import { applyPersonalMemory } from '#server/db/migrations/apply-personal-memory.js';
import { createPersonalMemoryService } from '#server/modules/memory/personal-store.js';
import { Store } from '#server/store.js';
import { AppError, now } from '#shared/errors.js';
import type { PersonalMemory, SavePersonalMemory } from '#shared/memory/personal.js';

function tempRoot(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-personal-memory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function project(root: string, id: string) {
  return { id, name: id, path: join(root, id), available: true, branch: '', createdAt: now() };
}

test('v35 upgrade rolls back its schema and version on interruption, then preserves project data', (t) => {
  const root = tempRoot(t);
  const original = project(root, 'old');
  const connection = openWorkbenchDatabase(join(root, 'atelier.sqlite'));
  try {
    connection.configurePragmas();
    for (const migration of connection.migrations) {
      if (migration.version <= 35) connection.writeTransaction(migration.apply);
    }
    assert.equal(connection.readUserVersion(), 35);
    connection.repos.documents.put('projects', original);
    const upgrade = connection.migrations.find((migration) => migration.version === 36);
    assert.ok(upgrade, 'v36 personal memory migration is registered');
    assert.throws(
      () =>
        connection.writeTransaction(() => {
          upgrade.apply();
          assert.equal(connection.readUserVersion(), 36);
          throw new Error('interrupted');
        }),
      /interrupted/,
    );
    assert.equal(connection.readUserVersion(), 35);
    assert.deepEqual(
      connection.db
        .prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'personal_memory%'")
        .all(),
      [],
    );
  } finally {
    connection.db.close();
  }
  const store = new Store(root);
  try {
    assert.deepEqual(store.get('projects', original.id), original);
    assert.deepEqual(createPersonalMemoryService(store).read(original.id), initial);
    assert.deepEqual(store.db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(store.db.prepare('PRAGMA user_version').get(), {
      user_version: LATEST_SCHEMA_VERSION,
    });
  } finally {
    store.db.close();
  }
});

const initial: PersonalMemory = { revision: 0, projectRevision: 0, choices: [], enabled: true };
const saveBoth: SavePersonalMemory = {
  ...initial,
  choices: ['english', 'concise'],
  enabled: false,
  confirmed: true,
};
const saved: PersonalMemory = {
  revision: 1,
  projectRevision: 1,
  choices: ['english', 'concise'],
  enabled: false,
};

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-personal-memory-'));
  const store = new Store(root);
  t.after(() => {
    store.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  for (const id of ['a', 'b']) store.put('projects', project(root, id));
  return { store, service: createPersonalMemoryService(store) };
}

test('fresh defaults, independent revisions, retry and reset persist across connections to one data root', (t) => {
  const { store, service } = fixture(t);
  assert.deepEqual(service.read('a'), initial);
  assert.deepEqual(service.save('a', { ...initial, confirmed: true }), initial);
  assert.deepEqual(service.save('a', saveBoth), saved);
  assert.deepEqual(service.save('a', saveBoth), saved);
  assert.deepEqual(service.save('a', { ...saveBoth, choices: ['concise', 'english'] }), saved);
  const other = new Store(store.directory);
  try {
    const second = createPersonalMemoryService(other);
    assert.deepEqual(second.read('a'), saved);
    const otherProject = { ...saved, projectRevision: 0, enabled: true };
    assert.deepEqual(second.read('b'), otherProject);
    assert.deepEqual(second.save('b', { ...otherProject, choices: [], confirmed: true }), {
      ...initial,
      revision: 2,
    });
    const disabled = { ...initial, revision: 2, projectRevision: 1, enabled: false };
    assert.deepEqual(service.read('a'), disabled);
    assert.deepEqual(service.save('a', { ...disabled, enabled: true, confirmed: true }), {
      ...initial,
      revision: 2,
      projectRevision: 2,
    });
    assert.deepEqual(second.read('b'), { ...initial, revision: 2 });
  } finally {
    other.db.close();
  }
  assert.deepEqual(fixture(t).service.read('a'), initial);
});

test('replaying v36 preserves saved choices and switch versions', (t) => {
  const { store, service } = fixture(t);
  service.save('a', saveBoth);
  store.transaction(() => applyPersonalMemory(store.db.exec.bind(store.db)));
  assert.deepEqual(service.read('a'), saved);
});

test('stale global or project revisions block the whole changed request', (t) => {
  const { service } = fixture(t);
  service.save('a', saveBoth);
  const conflict = (error: unknown) =>
    error instanceof AppError && error.status === 409 && error.code === 'PERSONAL_MEMORY_CONFLICT';
  assert.throws(() => service.save('b', { ...saveBoth, choices: ['chinese'] }), conflict);
  assert.throws(
    () => service.save('a', { ...saveBoth, revision: 1, choices: ['chinese'], enabled: true }),
    conflict,
  );
  assert.deepEqual(service.read('a'), saved);
  assert.deepEqual(service.read('b'), { ...saved, enabled: true, projectRevision: 0 });
});

test('failed second write rolls back the global selection and allows clean retry', (t) => {
  const { store, service } = fixture(t);
  store.db.exec(
    "CREATE TEMP TRIGGER interrupt_toggle BEFORE INSERT ON personal_memory_projects BEGIN SELECT RAISE(ABORT, 'interrupted'); END;",
  );
  assert.throws(() => service.save('a', saveBoth), /interrupted/);
  assert.deepEqual(service.read('a'), initial);
  store.db.exec('DROP TRIGGER interrupt_toggle');
  assert.deepEqual(service.save('a', saveBoth), saved);
});

test('deleting a project removes only its switch, and missing projects cannot access the global choices', (t) => {
  const { store, service } = fixture(t);
  service.save('a', saveBoth);
  service.save('b', { ...saveBoth, revision: 1 });
  store.delete('projects', 'a');
  const missing = (error: unknown) => error instanceof AppError && error.status === 404;
  assert.throws(() => service.read('a'), missing);
  assert.throws(() => service.save('a', { ...saved, choices: [], confirmed: true }), missing);
  assert.deepEqual(service.read('b'), saved);
  store.put('projects', project(store.directory, 'a'));
  assert.deepEqual(service.read('a'), { ...saved, enabled: true, projectRevision: 0 });
  assert.deepEqual(store.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('unconfirmed, extra, arbitrary, duplicate and incompatible inputs cannot enter storage', (t) => {
  const { service } = fixture(t);
  for (const changes of [
    { confirmed: false },
    { confirmed: undefined },
    { revision: -1 },
    { projectRevision: 1.25 },
    { enabled: 1 },
    { source: '/private/project' },
    { choices: ['arbitrary project text'] },
    { choices: ['plan', 'plan'] },
    { choices: ['chinese', 'english'] },
    { choices: ['concise', 'detailed'] },
  ]) {
    assert.throws(() => Reflect.apply(service.save, service, ['a', { ...saveBoth, ...changes }]));
  }
  assert.deepEqual(service.read('a'), initial);
});

test('stored malformed choices fail closed on reads and writes', (t) => {
  const { store, service } = fixture(t);
  store.db
    .prepare('UPDATE personal_memory SET choices_json = ?')
    .run(JSON.stringify(['private project text']));
  const corrupt = (error: unknown) =>
    error instanceof Error && error.message === 'Invalid stored personal memory.';
  assert.throws(() => service.read('a'), corrupt);
  assert.throws(() => service.save('b', saveBoth), corrupt);
  store.db.exec('DELETE FROM personal_memory');
  assert.throws(() => service.read('a'), corrupt);
});
