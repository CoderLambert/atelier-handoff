/**
 * @file 验证会话持久角色管理和已授权版本的运行隔离。
 * @implementation 使用隔离项目与真实本地存储，模拟宿主批准、拒绝和批准期间的并发修改。
 * @updated 2027-01-02T14:00:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createTeamRoleService, type TeamRoleApproval } from '#server/modules/subagents/index.js';
import { Store } from '#server/store.js';
import { now } from '#shared/types.js';

const draft = {
  action: 'create',
  name: 'team-reader',
  description: 'Inspect README',
  instructions: 'Inspect the first line.',
  tools: ['Read', 'Grep'],
  enable: true,
};
const allow = async () => true;

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-team-roles-'));
  const root = join(directory, 'project');
  await mkdir(root);
  const previous = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
  const personal = join(directory, 'personal');
  process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = personal;
  let store = new Store(join(directory, 'data'));
  t.after(async () => {
    if (previous === undefined) delete process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
    else process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = previous;
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const projectId = randomUUID();
  store.put('projects', {
    id: projectId,
    name: 'Test',
    path: root,
    branch: '',
    available: true,
    createdAt: now(),
  });
  const context = { projectId, mode: 'edit' as const };
  const run = { ...context, workingDirectory: root, parentTools: ['Read', 'Bash'] };
  const service = () =>
    createTeamRoleService({
      store,
      resolveProjectRoot: (id) => (id === projectId ? root : null),
      listProfiles: () => [],
    });
  return {
    context,
    run,
    personal,
    filename: join(root, '.claude', 'agents', 'team-reader.md'),
    roles: service(),
    restart() {
      store.close();
      store = new Store(join(directory, 'data'));
      return service();
    },
  };
}

test('one approved create can enable the frozen readonly version immediately and across restart', async (t) => {
  const { roles, run, context, personal, restart, filename } = await fixture(t);
  await mkdir(personal);
  await symlink(filename, join(personal, 'refused.md'));
  const approvals: TeamRoleApproval[] = [];
  const result = await roles.mutate(draft, context, async (operation) => {
    approvals.push(operation);
    return true;
  });
  assert.ok('role' in result && result.role);
  const { id, version, slug, source } = result.role;
  const ref = { id, version, slug, source };
  assert.deepEqual(
    approvals.map((op) => [op.action, op.enable, op.version]),
    [['create', true, version]],
  );
  assert.doesNotMatch(JSON.stringify(result), /Inspect the first line/);
  const loaded = await roles.loadGrantedRole(run, ref);
  assert.equal(loaded.definition.prompt, draft.instructions);
  assert.deepEqual(loaded.definition.tools, ['Read']);
  assert.equal(loaded.identity.roleVersion, version);
  loaded.verify();
  const restarted = restart();
  const rebound = await restarted.loadGrantedRole(run, ref);
  await restarted.mutate({ action: 'revoke', id, version }, context, allow);
  assert.throws(rebound.verify, { code: 'SUBAGENT_BINDING_CHANGED' });
  await assert.rejects(restarted.loadGrantedRole(run, ref), { code: 'SUBAGENT_BINDING_CHANGED' });
});

test('role text and model-supplied confirmation cannot authorize writes or leak credentials', async (t) => {
  const { roles, context, filename } = await fixture(t);
  const never = async () => assert.fail('approval unexpectedly reached');
  await assert.rejects(roles.mutate({ ...draft, confirmed: true }, context, never));
  await assert.rejects(roles.mutate({ ...draft, tools: ['Write'] }, context, never));
  await assert.rejects(
    roles.mutate({ ...draft, instructions: 'password = hidden-value' }, context, never),
  );
  await assert.rejects(roles.mutate(draft, { ...context, mode: 'readonly' }, never), {
    code: 'FORBIDDEN',
  });
  await assert.rejects(
    roles.mutate(draft, context, async () => false),
    { code: 'FORBIDDEN' },
  );
  await assert.rejects(readFile(filename), { code: 'ENOENT' });
});

test('enable reuses the existing file, rejects approval-time version changes, and description updates drop eligibility of the old version', async (t) => {
  const { roles, context, run, filename } = await fixture(t);
  await roles.mutate({ ...draft, enable: false }, context, allow);
  const original = await readFile(filename, 'utf8');
  const first = (await roles.list(context)).roles[0];
  assert.ok(first);
  const { id, version, slug, source } = first;
  const enable = { action: 'enable', id, version };
  await assert.rejects(
    roles.mutate(enable, context, async () => {
      await writeFile(filename, original + '\nChanged');
      return true;
    }),
    { code: 'SUBAGENT_BINDING_CHANGED' },
  );
  await writeFile(filename, original);
  await roles.mutate(enable, context, allow);
  assert.equal(await readFile(filename, 'utf8'), original);
  const ref = { id, version, slug, source };
  const loaded = await roles.loadGrantedRole(run, ref);
  await roles.mutate(
    { action: 'update', id, version, description: 'Read test sources' },
    context,
    allow,
  );
  assert.throws(loaded.verify, { code: 'SUBAGENT_BINDING_CHANGED' });
  const changed = (await roles.list(context)).roles[0];
  assert.ok(changed && changed.version !== version);
  assert.equal(changed.invocation, 'manual');
  await assert.rejects(roles.loadGrantedRole(run, { ...ref, version: changed.version }), {
    code: 'SUBAGENT_BINDING_CHANGED',
  });
});
