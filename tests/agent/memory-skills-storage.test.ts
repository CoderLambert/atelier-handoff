/**
 * @file 验证 v39 Skill 账本的迁移、项目隔离及全局库联动。
 * @implementation 使用隔离 SQLite 与真实 ProjectExtensions，跨连接检查嵌套保存、版本冲突、事务回滚和项目级联。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '#server/db/connection.js';
import { ProjectExtensions } from '#server/infra/skills/extensions.js';
import { Store } from '#server/store.js';
import { now } from '#shared/errors.js';
import { emptyExperienceState } from '#shared/memory/experience.js';
import { emptySkillLedger, type SkillLedger } from '#shared/memory/skill-evolution.js';
import { RUNTIME_MIGRATIONS } from '../../scripts/linux/release-manifest.mjs';

function project(root: string, id: string) {
  return { id, name: id, path: join(root, id), branch: '', available: true, createdAt: now() };
}
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-skill-ledger-'));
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

test('v38 upgrades survive interruption and repeat without rewriting experiences or global skills', (t) => {
  const { root, open } = fixture(t);
  const path = join(root, 'atelier.sqlite');
  const old = openWorkbenchDatabase(path);
  const experience = { ...emptyExperienceState(), revision: 1, suppressed: ['a'.repeat(64)] };
  try {
    old.configurePragmas();
    for (const migration of old.migrations)
      if (migration.version <= 38) old.writeTransaction(migration.apply);
    assert.equal(old.readUserVersion(), 38);
    old.writeTransaction(() => {
      old.repos.documents.put('projects', project(root, 'a'));
      assert.equal(old.repos.memoryExperience.write('a', experience), true);
    });
    const upgrade = old.migrations.find((item) => item.version === 39);
    assert.ok(upgrade, 'missing v39 upgrade');
    assert.throws(
      () =>
        old.writeTransaction(() => {
          upgrade.apply();
          assert.equal(old.readUserVersion(), 39);
          throw new Error('interrupted');
        }),
      /interrupted/,
    );
    assert.equal(old.readUserVersion(), 38);
    assert.equal(
      old.db.prepare("SELECT name FROM sqlite_schema WHERE name='memory_skills'").get(),
      undefined,
    );
  } finally {
    old.db.close();
  }
  const current = open();
  assert.deepEqual(current.db.prepare('PRAGMA user_version').get(), {
    user_version: LATEST_SCHEMA_VERSION,
  });
  assert.deepEqual(current.repos.memoryExperience.read('a'), experience);
  assert.deepEqual(current.repos.memorySkills.read('a'), emptySkillLedger());
  assert.equal(
    current.transaction(() => current.repos.memorySkills.write('a', first)),
    true,
  );
  const registry = new ProjectExtensions(current);
  const skill = registry.saveGlobalSkill({
    kind: 'skill',
    name: 'local-guide',
    body: 'Keep existing instructions.',
  });
  const replay = openWorkbenchDatabase(path);
  try {
    const upgrade = replay.migrations.find((item) => item.version === 39);
    assert.ok(upgrade);
    replay.writeTransaction(upgrade.apply);
    replay.assertForeignKeyIntegrity();
    assert.deepEqual(replay.repos.memorySkills.read('a'), first);
  } finally {
    replay.db.close();
  }
  assert.equal(registry.listGlobalSkills()[0]?.id, skill.id);
  assert.ok(RUNTIME_MIGRATIONS.includes('server/db/migrations/0039-memory-skills.sql'));
});

const first: SkillLedger = { ...emptySkillLedger(), revision: 1, ignored: ['b'.repeat(64)] };

function seeded(t: TestContext) {
  const { root, open } = fixture(t);
  const owner = open(),
    peer = open();
  for (const id of ['p', 'q']) owner.put('projects', project(root, id));
  const registry = new ProjectExtensions(owner);
  const observer = new ProjectExtensions(peer);
  return { owner, peer, registry, observer };
}

test('a project ledger cannot be inserted twice, skip revisions or overwrite a concurrent decision', (t) => {
  const { owner, peer } = seeded(t);
  const write = (store: Store, id: string, next: SkillLedger) =>
    store.transaction(() => store.repos.memorySkills.write(id, next));
  assert.equal(owner.repos.memorySkills.read('missing'), null);
  assert.equal(write(owner, 'missing', first), false);
  assert.deepEqual(peer.repos.memorySkills.read('p'), emptySkillLedger());
  assert.equal(write(owner, 'p', { ...first, revision: 2 }), false);
  assert.equal(write(owner, 'p', first), true);
  assert.equal(write(peer, 'p', first), false);
  assert.deepEqual(peer.repos.memorySkills.read('q'), emptySkillLedger());
  const second = { ...first, revision: 2, ignored: [] };
  assert.equal(write(peer, 'p', second), true);
  assert.equal(write(owner, 'p', { ...first, revision: 2 }), false);
  assert.deepEqual(owner.repos.memorySkills.read('p'), second);
});

test('the ledger rejects freeform fields, invalid digests, oversized rows and damaged snapshots', (t) => {
  const { owner } = seeded(t);
  const repo = owner.repos.memorySkills;
  const write = (next: SkillLedger) => owner.transaction(() => repo.write('p', next));
  const injected = { ...first, workspace: '/private/project' };
  assert.throws(() => write(injected));
  assert.throws(() => write({ ...first, ignored: ['not a digest'] }));
  const ignored = Array.from({ length: 64 }, (_, i) => i.toString(16).padStart(64, '0'));
  assert.throws(() => write({ ...first, ignored: [...ignored, 'a'.repeat(64)] }));
  assert.equal(write({ ...first, ignored }), true);
  assert.deepEqual(repo.read('p')?.ignored, ignored);
  const tamper = owner.db.prepare("UPDATE memory_skills SET state_json = ? WHERE project_id = 'p'");
  assert.throws(() => tamper.run('not JSON'));
  assert.throws(() => tamper.run(JSON.stringify({ ...first, revision: 2 })));
  assert.throws(() => tamper.run(JSON.stringify({ ...first, padding: '中'.repeat(350000) })));
  tamper.run(JSON.stringify(injected));
  assert.throws(() => repo.read('p'), { message: 'Invalid stored memory skills state.' });
});

const generated = {
  kind: 'skill',
  name: 'check-dependencies',
  body: 'Inspect dependency declarations before retrying the build.',
  description: 'Dependency checklist',
  enabled: true,
};

function approval(skill: { id: string; name: string; version: number }): SkillLedger {
  return {
    ...emptySkillLedger(),
    revision: 1,
    records: [
      {
        id: skill.id,
        name: skill.name,
        version: skill.version,
        archived: false,
        createdAt: 1,
        updatedAt: 1,
        fingerprint: 'c'.repeat(64),
        proof: 'd'.repeat(64),
        history: [],
      },
    ],
  };
}

test('a nested global save remains invisible and rolls back with its owner ledger', (t) => {
  const { owner, peer, registry, observer } = seeded(t);
  assert.throws(
    () =>
      owner.transaction(() => {
        const created = registry.saveGlobalSkill(generated);
        assert.equal(owner.repos.memorySkills.write('p', approval(created)), true);
        assert.deepEqual(observer.listGlobalSkills(), []);
        assert.deepEqual(peer.repos.memorySkills.read('p'), emptySkillLedger());
        throw new Error('interrupted approval');
      }),
    /interrupted approval/,
  );
  assert.deepEqual(registry.listGlobalSkills(), []);
  assert.deepEqual(owner.repos.memorySkills.read('p'), emptySkillLedger());
});

test('ledger failure and global version conflict both roll back, then deleting the project preserves approved skills', (t) => {
  const { owner, peer, registry, observer } = seeded(t);
  const repo = owner.repos.memorySkills;
  const created = owner.transaction(() => {
    const saved = registry.saveGlobalSkill(generated);
    assert.equal(repo.write('p', approval(saved)), true);
    return saved;
  });
  const original = observer.listGlobalSkills();
  const stored = approval(created);
  assert.deepEqual(peer.repos.memorySkills.read('p'), stored);
  assert.deepEqual(peer.repos.memorySkills.read('q'), emptySkillLedger());
  owner.db.exec(
    "CREATE TEMP TRIGGER fail_ledger BEFORE UPDATE ON memory_skills BEGIN SELECT RAISE(ABORT,'ledger failed'); END;",
  );
  assert.throws(
    () =>
      owner.transaction(() => {
        const edited = registry.saveGlobalSkill(
          { version: created.version, body: 'Revised checklist.' },
          created.id,
        );
        assert.equal(edited.version, created.version + 1);
        repo.write('p', { ...approval(edited), revision: 2 });
      }),
    /ledger failed/,
  );
  owner.db.exec('DROP TRIGGER fail_ledger');
  assert.deepEqual(observer.listGlobalSkills(), original);
  assert.deepEqual(peer.repos.memorySkills.read('p'), stored);
  assert.throws(
    () =>
      owner.transaction(() => {
        assert.equal(repo.write('p', { ...stored, revision: 2, ignored: first.ignored }), true);
        registry.saveGlobalSkill(
          { version: created.version + 1, body: 'Stale change.' },
          created.id,
        );
      }),
    { code: 'EXTENSION_CHANGED' },
  );
  assert.deepEqual(peer.repos.memorySkills.read('p'), stored);
  assert.deepEqual(observer.listGlobalSkills(), original);
  owner.delete('projects', 'p');
  assert.equal(peer.repos.memorySkills.read('p'), null);
  owner.put('projects', project(owner.directory, 'p'));
  assert.deepEqual(peer.repos.memorySkills.read('p'), emptySkillLedger());
  assert.deepEqual(observer.listGlobalSkills(), original);
  const skill = observer.installedSkills('q').find((item) => item.id === created.id);
  assert.ok(skill && skill.kind === 'skill');
  assert.equal(skill.autoInvoke, false);
  assert.equal(skill.body, generated.body);
});

test('the complete 16-skill ledger includes six rollback versions and refuses excess entries', (t) => {
  const { owner } = seeded(t);
  const example = approval({ id: 'skill', name: generated.name, version: 7 }).records[0];
  assert.ok(example);
  const history = Array.from({ length: 6 }, (_, i) => ({
    version: i + 1,
    body: '步'.repeat(2000),
    description: '查'.repeat(500),
  }));
  const records = Array.from({ length: 16 }, (_, i) => ({
    ...example,
    id: 'item-' + i,
    name: 'skill-' + i,
    history,
  }));
  const write = (next: SkillLedger) =>
    owner.transaction(() => owner.repos.memorySkills.write('p', next));
  assert.throws(() => write({ ...first, records: [...records, example] }));
  assert.throws(() =>
    write({ ...first, records: [{ ...example, history: [...history, ...history] }] }),
  );
  assert.equal(write({ ...first, records }), true);
  assert.deepEqual(owner.repos.memorySkills.read('p'), { ...first, records });
});
