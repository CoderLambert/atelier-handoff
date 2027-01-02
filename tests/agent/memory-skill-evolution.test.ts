/**
 * @file 验证用户批准的 Skill 创建、改进、来源保护和撤销。
 * @implementation 复用共享夹具的真实本机全局库和继承目录，注入已核实经验视图，核验授权、重放及事务回滚。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { skillFixture as fixture } from '../fixtures/memory-workflow.js';

test('approve creates only a global manual skill, repeated approval cannot duplicate, update can be undone', async (t) => {
  const f = fixture(t);
  const action = await f.approve();
  assert.equal(f.extensions.listGlobalSkills().length, 0);
  const response = await f.apply(action);
  assert.equal(response.proposals.length, 0);
  const item = f.extensions.listGlobalSkills()[0];
  assert.ok(item?.kind === 'skill');
  assert.equal(item.autoInvoke, false);
  assert.equal(item.modelInvocable, false);
  assert.ok(item.enabled);
  assert.equal(
    f.inheritance
      .snapshot(f.skills.context('q', undefined, true), true)
      .view.items.find((e) => e.id === item.id)?.effective,
    'manual',
  );
  assert.doesNotMatch(item.body, /session1|run-1/);
  assert.equal((await f.service.read('q', 'en')).history.length, 0);
  await assert.rejects(f.apply(action));
  assert.equal(f.extensions.listGlobalSkills().length, 1);
  f.experience.entries.unshift(f.example(3));
  const update = await f.approve();
  const changed = await f.apply({
    ...update,
    body: update.body + '\nCompare the validation results.',
  });
  assert.equal(changed.history[0]?.version, 2);
  const restored = await f.apply({
    action: 'undo',
    global: true,
    confirmed: true,
    id: item.id,
    revision: changed.revision,
    snapshot: changed.snapshot,
  });
  assert.equal(restored.history[0]?.after, action.body);
  const archived = await f.apply({
    action: 'undo',
    global: true,
    confirmed: true,
    id: item.id,
    revision: restored.revision,
    snapshot: restored.snapshot,
  });
  assert.ok(archived.history[0]?.archived);
  assert.equal(f.extensions.listGlobalSkills()[0]?.enabled, false);
});
test('forged approval, stale experience, sensitive data and executable metadata fail before writing', async (t) => {
  const f = fixture(t);
  const action = await f.approve();
  for (const body of [
    '---\nallowed-tools: Bash\n---\nDo it',
    '!`cat file`',
    'https://bad.invalid',
    'read /home/user/secret',
    'password: fake-secret',
    '```sh\nmake test\n```',
  ]) {
    await assert.rejects(f.apply({ ...action, body }), body);
  }
  await assert.rejects(f.apply({ ...action, key: 'b'.repeat(64) }));
  f.experience.entries.pop();
  await assert.rejects(f.apply(action));
  assert.equal(f.extensions.listGlobalSkills().length, 0);
});
test('manual changes and repository skills are never overwritten', async (t) => {
  const f = fixture(t);
  const action = await f.approve();
  const proposed = (await f.read()).proposals[0];
  assert.ok(proposed);
  const path = join(f.base, 'p', '.claude', 'skills', proposed.name);
  mkdirSync(path, { recursive: true });
  writeFileSync(
    join(path, 'SKILL.md'),
    '---\nname: ' + proposed.name + '\ndescription: Fix npm build dependencies\n---\nManual',
  );
  await assert.rejects(f.apply(action));
  const current = await f.read();
  assert.equal(current.proposals[0]?.kind, 'protected');
  assert.equal(current.proposals[0]?.source, 'workspace');
  await assert.rejects(f.apply(await f.approve()));
  const rejected = await f.apply({
    action: 'reject',
    confirmed: true,
    revision: current.revision,
    snapshot: current.snapshot,
    key: current.proposals[0].key,
  });
  assert.deepEqual(rejected.proposals, []);
});
test('manual edits transfer protection, including against undo', async (t) => {
  const f = fixture(t);
  const created = await f.apply(await f.approve());
  const entry = created.history[0];
  assert.ok(entry);
  f.extensions.saveGlobalSkill({ version: entry.version, body: 'Manually changed' }, entry.id);
  const current = await f.read();
  assert.equal(current.history[0]?.editable, false);
  for (const view of [created, current]) {
    await assert.rejects(
      f.apply({
        action: 'undo',
        id: entry.id,
        global: true,
        confirmed: true,
        revision: view.revision,
        snapshot: view.snapshot,
      }),
    );
  }
});
test('concurrent approvals in two projects cannot claim the same global skill', async (t) => {
  const f = fixture(t, true);
  const a = await f.approve();
  const b = await f.service.read('q', 'en');
  const item = b.proposals[0];
  assert.ok(item);
  const results = await Promise.allSettled([
    f.apply(a),
    f.service.apply('q', 'en', { ...a, snapshot: b.snapshot, key: item.key }),
  ]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(f.extensions.listGlobalSkills().length, 1);
  const other = await f.service.read(results[0]?.status === 'fulfilled' ? 'q' : 'p', 'en');
  assert.equal(other.proposals[0]?.kind, 'protected');
  assert.equal(other.history.length, 0);
});
