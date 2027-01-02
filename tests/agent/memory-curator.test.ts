/**
 * @file 验证知识整理的阅读范围、归档、保护与恢复。
 * @implementation 用真实全局库、临时项目和可撤销的模拟插件授权检查手工接管、跨项目重放及失效来源。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createCurator } from '#server/modules/memory/curator/service.js';
import type { CuratorAction, CuratorView } from '#shared/memory/curator.js';
import { skillFixture } from '../fixtures/memory-workflow.js';
const signal = new AbortController().signal;
async function fixture(t: TestContext) {
  const f = skillFixture(t);
  const approved = await f.approve();
  await f.apply(approved);
  let now = Date.now();
  const curator = createCurator(f.deps, () => now);
  const read = () => curator.read('p', signal);
  const command = (state: CuratorView, action: CuratorAction['action']): CuratorAction => ({
    confirmed: true,
    global: true,
    action,
    id: state.skills[0]?.id ?? '',
    revision: state.revision,
    snapshot: state.snapshot,
  });
  const apply = (state: CuratorView, action: CuratorAction['action']) =>
    curator.apply('p', command(state, action), signal);
  return {
    ...f,
    approved,
    curator,
    readReport: read,
    command,
    maintain: apply,
    age() {
      now += 91 * 86400000;
    },
  };
}
test('pinned skills reject evolution undo and archive, require fresh confirmation to restore', async (t) => {
  const f = await fixture(t);
  const start = await f.readReport();
  const effectInQ = () =>
    f.inheritance
      .snapshot(f.skills.context('q', undefined, true), true)
      .view.items.find((item) => item.id === start.skills[0]?.id)?.effective;
  assert.equal(effectInQ(), 'manual');
  assert.equal(start.skills[0]?.idle, false);
  const pinned = await f.maintain(start, 'pin');
  assert.equal(pinned.skills[0]?.pinned, true);
  await assert.rejects(f.maintain(pinned, 'archive'));
  await assert.rejects(f.maintain(start, 'archive'));
  const preview = await f.read();
  assert.equal(preview.history[0]?.editable, false);
  await assert.rejects(
    f.apply({
      action: 'undo',
      id: pinned.skills[0]?.id ?? '',
      revision: preview.revision,
      snapshot: preview.snapshot,
      confirmed: true,
      global: true,
    }),
  );
  const open = await f.maintain(pinned, 'unpin');
  f.age();
  const later = await f.readReport();
  assert.ok(later.skills[0]?.idle);
  await assert.rejects(f.maintain(open, 'archive'));
  const archived = await f.maintain(later, 'archive');
  assert.equal(archived.skills[0]?.archived, true);
  assert.equal(effectInQ(), 'off');
  assert.equal(f.extensions.listGlobalSkills()[0]?.enabled, false);
  await assert.rejects(f.curator.apply('q', f.command(archived, 'restore'), signal));
  const restored = await f.maintain(archived, 'restore');
  assert.equal(restored.skills[0]?.body, f.approved.body);
  assert.equal(restored.skills[0]?.archived, false);
  assert.equal(effectInQ(), 'manual');
  assert.equal(restored.skills[0]?.idle, false);
  assert.equal(f.extensions.listGlobalSkills()[0]?.enabled, true);
  assert.equal((await f.curator.read('q', signal)).skills.length, 0);
});
test('missing and expired evidence surface without exposing tool data or changing source', async (t) => {
  const f = await fixture(t);
  f.experience.entries.push(
    { ...f.example(4), status: 'missing' },
    { ...f.example(5), status: 'changed' },
    { ...f.example(6), status: 'expired' },
  );
  const report = await f.readReport();
  assert.equal(report.available, false);
  assert.deepEqual(
    report.experiences.map((x) => x.status),
    ['missing', 'changed', 'expired'],
  );
  assert.doesNotMatch(JSON.stringify(report), /verificationId|repairId|failureId/);
  assert.equal(f.experience.entries.length, 5);
  const entry = report.skills[0];
  assert.ok(entry);
  f.extensions.saveGlobalSkill({ version: entry.version, body: 'human takes over' }, entry.id);
  await assert.rejects(f.maintain(report, 'archive'));
  const manual = await f.readReport();
  assert.equal(manual.skills[0]?.managed, false);
  assert.equal(manual.skills[0]?.body, '');
  await assert.rejects(f.maintain(manual, 'archive'));
  assert.equal(f.extensions.listGlobalSkills()[0]?.enabled, true);
});

test('plugin scope is rechecked on return and closed sessions cannot write', async (t) => {
  const f = await fixture(t);
  let approved = true;
  let called = 0;
  const digest = 'c'.repeat(64);
  const service = createCurator({
    ...f.deps,
    pluginLifecycle: {
      getInstalled: (id) => ({
        id,
        packageDigest: digest,
        trustLevel: 'trusted-host',
        trustedApprovedDigest: approved ? digest : null,
        grantedPermissions: ['backend-worker'],
      }),
      isEnabled: (_, project) => project === 'p',
      readPreferences: () => ({ allowTrustedHostPlugins: true }),
    },
    externalPluginWorkerHost: {
      async call(_, method, input, options) {
        called++;
        assert.equal(method, 'memory.list');
        assert.deepEqual(input, {});
        assert.equal(options?.projectId, 'p');
        assert.equal(options?.expectedDigest, digest);
        approved = false;
        return { items: [] };
      },
    },
  });
  await assert.rejects(service.read('p', signal));
  const report = await service.read('p', signal);
  assert.equal(report.available, false);
  assert.equal(called, 1);
  await assert.rejects(service.apply('p', f.command(report, 'archive'), AbortSignal.abort()));
  assert.equal(f.extensions.listGlobalSkills()[0]?.enabled, true);
});

test('removing the global skill revokes pending approval and suppresses re-creation from old experiences', async (t) => {
  const f = await fixture(t);
  f.experience.entries.unshift(f.example(3));
  const pending = await f.approve();
  const item = (await f.readReport()).skills[0];
  assert.ok(item);
  f.extensions.removeGlobalSkill(item.id, item.version);
  await assert.rejects(f.apply({ ...pending, body: pending.body + '\nVerify again.' }));
  assert.deepEqual((await f.read()).proposals, []);
  const report = await f.readReport();
  assert.equal(report.skills[0]?.managed, false);
  await assert.rejects(f.maintain(report, 'restore'));
  assert.deepEqual(f.extensions.listGlobalSkills(), []);
});
