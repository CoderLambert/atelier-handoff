/**
 * @file 验证任务经验 v38 升级、项目隔离及工具查询的读取边界。
 * @implementation 在隔离 SQLite 内注入迁移与事务中断，双连接验证并发，检查最近工具窗口的顺序、解码和索引计划。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '#server/db/connection.js';
import { Store } from '#server/store.js';
import { now } from '#shared/errors.js';
import { emptyExperienceState, type ExperienceState } from '#shared/memory/experience.js';
import { emptyLearningState } from '#shared/memory/learning.js';
import { RUNTIME_MIGRATIONS } from '../../scripts/linux/release-manifest.mjs';

function project(root: string, id: string) {
  return { id, name: id, path: join(root, id), branch: '', available: true, createdAt: now() };
}
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-experience-'));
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

const entry: ExperienceState['entries'][number] = {
  id: 'e',
  manager: 'pnpm',
  check: 'typecheck',
  cause: 'dependencies',
  repair: 'install',
  runId: 'run',
  sessionId: 'session',
  confirmed: false,
  failureId: 'first',
  repairId: 'second',
  verificationId: 'third',
  verifiedAt: 42,
  environment: 'a'.repeat(64),
  proof: 'b'.repeat(64),
};
const first: ExperienceState = { revision: 1, enabled: true, since: 12, entries: [entry] };

test('v38 ships and failed upgrades atomically restore the v37 state and tool schema', (t) => {
  const { root, open } = fixture(t);
  const old = openWorkbenchDatabase(join(root, 'atelier.sqlite'));
  const prior = { ...emptyLearningState(), revision: 1 };
  try {
    old.configurePragmas();
    for (const migration of old.migrations)
      if (migration.version <= 37) old.writeTransaction(migration.apply);
    assert.equal(old.readUserVersion(), 37);
    old.writeTransaction(() => {
      old.repos.documents.put('projects', project(root, 'a'));
      assert.equal(old.repos.memoryLearning.write('a', prior), true);
    });
    const upgrade = old.migrations.find((item) => item.version === 38);
    assert.ok(upgrade, 'missing v38 upgrade');
    assert.throws(
      () =>
        old.writeTransaction(() => {
          upgrade.apply();
          assert.equal(old.readUserVersion(), 38);
          throw new Error('interrupted');
        }),
      /interrupted/,
    );
    assert.equal(old.readUserVersion(), 37);
    assert.deepEqual(
      old.db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE name IN ('memory_experience','tools_run_order')",
        )
        .all(),
      [],
    );
  } finally {
    old.db.close();
  }
  const current = open();
  assert.deepEqual(current.db.prepare('PRAGMA user_version').get(), {
    user_version: LATEST_SCHEMA_VERSION,
  });
  assert.deepEqual(current.repos.memoryLearning.read('a'), prior);
  assert.deepEqual(current.repos.memoryExperience.read('a'), emptyExperienceState());
  assert.equal(
    current.transaction(() => current.repos.memoryExperience.write('a', first)),
    true,
  );
  const replay = openWorkbenchDatabase(join(root, 'atelier.sqlite'));
  try {
    const upgrade = replay.migrations.find((item) => item.version === 38);
    assert.ok(upgrade);
    replay.writeTransaction(upgrade.apply);
    assert.deepEqual(replay.repos.memoryExperience.read('a'), first);
    replay.assertForeignKeyIntegrity();
  } finally {
    replay.db.close();
  }
  assert.ok(RUNTIME_MIGRATIONS.includes('server/db/migrations/0038-memory-experience.sql'));
});

test('experience writes use the previous revision, roll back and cascade independently by project', (t) => {
  const { root, open } = fixture(t);
  const a = open(),
    b = open();
  const repo = a.repos.memoryExperience;
  const write = (store: Store, id: string, next: ExperienceState) =>
    store.transaction(() => store.repos.memoryExperience.write(id, next));
  assert.equal(repo.read('p'), null);
  assert.equal(write(a, 'p', first), false);
  for (const id of ['p', 'q']) a.put('projects', project(root, id));
  assert.deepEqual(b.repos.memoryExperience.read('p'), emptyExperienceState());
  assert.equal(write(a, 'p', first), true);
  assert.equal(write(b, 'p', first), false);
  assert.equal(write(a, 'p', { ...first, revision: 3 }), false);
  const next = { ...first, revision: 2, enabled: false };
  assert.throws(
    () =>
      a.transaction(() => {
        assert.equal(repo.write('p', next), true);
        assert.equal(repo.write('q', first), true);
        throw new Error('interrupted');
      }),
    /interrupted/,
  );
  assert.deepEqual(b.repos.memoryExperience.read('p'), first);
  assert.deepEqual(repo.read('q'), emptyExperienceState());
  assert.equal(write(b, 'p', next), true);
  assert.equal(write(a, 'p', { ...first, revision: 2, entries: [] }), false);
  assert.equal(write(a, 'q', first), true);
  a.delete('projects', 'q');
  assert.equal(b.repos.memoryExperience.read('q'), null);
  a.put('projects', project(root, 'q'));
  assert.deepEqual(repo.read('q'), emptyExperienceState());
  assert.deepEqual(repo.read('p'), next);
});

test('only bounded, enumerated evidence is persisted and corrupted rows never return defaults', (t) => {
  const { root, open } = fixture(t);
  const store = open();
  store.put('projects', project(root, 'p'));
  const repo = store.repos.memoryExperience;
  const write = (next: ExperienceState) => store.transaction(() => repo.write('p', next));
  const invalid = { ...first, entries: [{ ...entry, command: 'private command' }] };
  assert.throws(() => write(invalid));
  assert.throws(() => write({ ...first, entries: Array.from({ length: 65 }, () => entry) }));
  assert.throws(() => write({ ...first, suppressed: ['raw message'] }));
  assert.throws(() =>
    write({ ...first, suppressed: Array.from({ length: 65 }, () => entry.proof) }),
  );
  const full = {
    ...first,
    suppressed: Array.from({ length: 64 }, (_, i) => i.toString(16).padStart(64, '0')),
    entries: Array.from({ length: 64 }, (_, i) => ({ ...entry, id: 'e' + i, runId: 'r' + i })),
  };
  const long = '中'.repeat(160);
  const oversized = {
    ...full,
    entries: full.entries.map((item) => ({
      ...item,
      id: long,
      runId: long,
      sessionId: long,
      failureId: long,
      repairId: long,
      verificationId: long,
    })),
  };
  assert.throws(() => write(oversized), { code: 'SQLITE_CONSTRAINT_CHECK' });
  assert.deepEqual(repo.read('p'), emptyExperienceState());
  assert.equal(write(full), true);
  assert.deepEqual(repo.read('p'), full);
  const update = store.db.prepare(
    "UPDATE memory_experience SET state_json = ? WHERE project_id = 'p'",
  );
  assert.throws(() => update.run('not JSON'));
  assert.throws(() => update.run(JSON.stringify({ ...first, revision: 2 })));
  assert.throws(() => update.run(JSON.stringify({ ...first, padding: '中'.repeat(45000) })));
  update.run(JSON.stringify(invalid));
  assert.throws(() => repo.read('p'), { message: 'Invalid stored memory experience state.' });
});

test('recent tool window uses an ordered index with no temporary sort', (t) => {
  const store = fixture(t).open();
  const plan = store.db
    .prepare(
      'EXPLAIN QUERY PLAN SELECT id, data FROM tools WHERE run_id = ? ORDER BY rowid DESC LIMIT ?',
    )
    .all('run', 2)
    .map((row) => row.detail)
    .join(' ');
  assert.match(plan, /SEARCH tools USING INDEX tools_run_order/u);
  assert.doesNotMatch(plan, /\bSCAN\b|TEMP B-TREE/u);
});

test('recent tools are limited before decoding, scoped by run, returned in insertion order', (t) => {
  const store = fixture(t).open();
  const tools = store.repos.tools;
  const put = (id: string, runId: string) =>
    store.put('tools', {
      id,
      runId,
      sessionId: 's',
      name: 'Bash',
      inputSummary: '{}',
      output: '',
      status: 'succeeded',
      startedAt: now(),
      endedAt: now(),
    });
  store.db
    .prepare('INSERT INTO tools (id,data) VALUES (?,?)')
    .run('broken', JSON.stringify({ id: 'broken', runId: 'r' }));
  put('last-by-id', 'r');
  put('z', 'r');
  put('other', 's');
  put('a', 'r');
  store.update('tools', 'last-by-id', { output: 'updated after the newest tool' });
  assert.deepEqual(
    tools.listRecentByRun('r', 2).map((item) => item.id),
    ['z', 'a'],
  );
  assert.deepEqual(
    tools.listRecentByRun('s', 2).map((item) => item.id),
    ['other'],
  );
  assert.deepEqual(tools.listRecentByRun('missing', 2), []);
  for (const limit of [0, -1, NaN, Infinity, 1.5])
    assert.deepEqual(tools.listRecentByRun('r', limit), []);
  assert.throws(() => tools.listRecentByRun('r', 4), { code: 'INVALID_STORED_RECORD' });
});
