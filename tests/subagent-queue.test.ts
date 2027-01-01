/**
 * @file 验证显式点名在接收、持久队列和独立运行之间的身份约束。
 * @implementation 跨受控修改、全工具自动化和本机信任使用隔离的 SQLite、真实目录与 Profile、替身执行器验证换源、换版、空快照和 Claude/Codex 实时插入边界。
 * @updated 2027-01-02T02:35:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { AgentProfiles } from '#server/infra/agent/profiles.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import { ProjectExtensions } from '#server/infra/skills/extensions.js';
import { SkillInheritance } from '#server/infra/skills/inheritance.js';
import { createLiveInsertion } from '#server/modules/message-queue/index.js';
import { createRunStarter, MessageQueue, queuedIntent } from '#server/modules/runs/index.js';
import { createSkillScope } from '#server/modules/skills/index.js';
import { listSubagents, resolveRunSubagents } from '#server/modules/subagents/index.js';
import { Store } from '#server/store.js';
import { emptyDraft, now, type Run } from '#shared/types.js';

const role = '---\nname: reader\ndescription: Inspect\ntools: Read\n---\nRead carefully.';

async function fixture(t: TestContext, nativeExecution = false) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-subagent-queue-'));
  const store = new Store(join(root, 'data'));
  const user = join(root, 'user');
  const before = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
  process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = user;
  t.after(async () => {
    if (before === undefined) delete process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
    else process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = before;
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  const path = join(root, 'project');
  const directory = join(path, '.claude', 'agents');
  await mkdir(directory, { recursive: true });
  await mkdir(user);
  const file = join(directory, 'role.md');
  await writeFile(file, role);
  const projectId = randomUUID();
  const sessionId = randomUUID();
  store.put('projects', {
    id: projectId,
    name: 'P',
    path,
    branch: '',
    available: true,
    createdAt: now(),
  });
  store.put('sessions', {
    id: sessionId,
    projectId,
    title: 'S',
    status: 'active',
    sdkSessionId: null,
    draft: emptyDraft(),
    createdAt: now(),
    updatedAt: now(),
  });
  store.projectSessionRefs.attach(projectId, sessionId, now());
  const extensions = new ProjectExtensions(store);
  const agents = new AgentProfiles(store, extensions);
  const inheritance = new SkillInheritance(store.skillInheritance, join(root, 'home'));
  const skills = createSkillScope({
    store,
    agents,
    extensions,
    inheritance,
    nativeExecution,
  });
  const messageQueue = new MessageQueue(store);
  const gateway = {
    effectiveConfig: () => ({
      gateway: 'http://127.0.0.1:1',
      model: 'fixture',
      maxTurns: 10,
      timeoutMs: 10000,
    }),
    connection: async () => assert.fail('unexpected gateway probe'),
    requireMagpieEnabled: () => assert.fail('unexpected gateway'),
    magpie: undefined,
  };
  const starts: Run[] = [];
  const runner = {
    start(run: Run) {
      starts.push(run);
      store.update('runs', run.id, { status: 'running' });
    },
    canInsertNow: () => true,
    insert: () => assert.fail('unexpected live insertion'),
  };
  const services = {
    store,
    skills,
    gateway,
    runner,
    messageQueue,
    nativeExecution,
    queueChanged() {},
    wakeQueue() {},
  };
  const live = createLiveInsertion(services);
  const start = createRunStarter({
    ...services,
    agents,
    inheritance,
    extensions,
    worktrees: { resolveSession: async () => path, directory: () => path, assertUnlocked() {} },
    files: new FileRecords(store),
    browserAccess: new DesktopBrowserAccess(store, () => false),
    probeGateway: false,
    isShuttingDown: () => false,
    isSessionDeleting: () => false,
    sameSessionRunning: () => Boolean(store.repos.runs.findActiveBySession(sessionId)),
    assertExecutionSlot() {},
    insertionAction: live.insertionAction,
  });
  const send = (text: string, extra = {}) =>
    start(sessionId, { text, idempotencyKey: randomUUID(), ...extra });
  async function enqueue(text: string) {
    const { queuedMessage } = await send(text);
    assert.ok(queuedMessage);
    const item = messageQueue.pending(sessionId, queuedMessage.id);
    assert.ok(item);
    return item;
  }
  const finish = (run: Run) =>
    store.update('runs', run.id, { status: 'completed', endedAt: now() });
  return {
    file,
    user,
    store,
    projectId,
    path,
    sessionId,
    agents,
    start,
    starts,
    send,
    enqueue,
    finish,
    live,
    messageQueue,
  };
}

test('explicit desktop plan pins investigation targets only with the feature enabled', async (t) => {
  const f = await fixture(t);
  const old = process.env.ATELIER_ENABLE_PLAN_SUBAGENTS;
  t.after(() => {
    if (old === undefined) delete process.env.ATELIER_ENABLE_PLAN_SUBAGENTS;
    else process.env.ATELIER_ENABLE_PLAN_SUBAGENTS = old;
  });
  for (const flag of ['0', '1']) {
    process.env.ATELIER_ENABLE_PLAN_SUBAGENTS = flag;
    const { run } = await f.start(
      f.sessionId,
      {
        text: '@agent-reader',
        purpose: 'plan-proposal',
        mode: 'readonly',
        idempotencyKey: randomUUID(),
      },
      null,
      undefined,
      { desktopPlan: true, command: { kind: 'plan' } },
    );
    assert.ok(run);
    assert.equal(run.subagentBindings?.[0]?.slug, flag === '1' ? 'reader' : undefined);
    f.finish(run);
  }
});

test('only explicit targets in the current body get server identities, never the supplied snapshot', async (t) => {
  const f = await fixture(t);
  f.agents.create(f.projectId, { name: 'auditor', instructions: 'Audit', capabilities: ['read'] });
  const catalog = await listSubagents({
    projectId: f.projectId,
    projectRoot: f.path,
    profiles: f.agents.list(f.projectId),
    mode: 'readonly',
  });
  const { run } = await f.send(
    '请 @agent-auditor，@agent-reader、@agent-reader。\n> @agent-atelier-explore\n`@agent-atelier-worker`',
    { subagentBindings: [] },
  );
  assert.ok(run);
  const expected = catalog.items
    .filter((i) => ['auditor', 'reader'].includes(i.slug))
    .map(({ slug, id, source, version }) => ({ slug, id, source, version }));
  assert.equal(expected.length, 2);
  assert.deepEqual(run.subagentBindings, expected);
  assert.deepEqual(f.starts[0]?.subagentBindings, expected);
  assert.deepEqual(f.store.get('runs', run.id).subagentBindings, expected);
  f.finish(run);
  assert.equal((await f.send('`@agent-reader`')).run?.subagentBindings, undefined);
});

async function pickRole(f: Awaited<ReturnType<typeof fixture>>, name: string) {
  const catalog = await listSubagents({
    projectId: f.projectId,
    projectRoot: f.path,
    profiles: f.agents.list(f.projectId),
    mode: 'readonly',
  });
  const item = catalog.items.find(({ slug }) => slug === name);
  assert.ok(item);
  const { slug, source, id, version } = item;
  return { slug, source, id, version };
}

for (const change of ['version', 'source', 'id', 'missing'] as const) {
  test(`picker rejects ${change} drift before accepting a message or enqueueing`, async (t) => {
    const f = await fixture(t);
    const selection = await pickRole(f, 'reader');
    if (change === 'version') await writeFile(f.file, role + ' Changed.');
    if (change === 'source') await rename(f.file, join(f.user, 'role.md'));
    if (change === 'id') await rename(f.file, join(f.path, '.claude', 'agents', 'other.md'));
    if (change === 'missing') await rm(f.file);
    const send = () => f.send('@agent-reader', { subagentSelections: [selection] });
    await assert.rejects(send(), { code: 'SUBAGENT_BINDING_CHANGED' });
    assert.equal(f.starts.length, 0);
    await f.send('first');
    await assert.rejects(send(), { code: 'SUBAGENT_BINDING_CHANGED' });
    assert.equal(f.messageQueue.hasPending(f.sessionId), false);
  });
}

test('picker only constrains server matches; typed roles still bind and file paths never do', async (t) => {
  const f = await fixture(t);
  const selection = await pickRole(f, 'reader');
  const extra = { subagentSelections: [selection] };
  for (const text of ['@./agent-reader', '`@agent-reader`', 'hello']) {
    await assert.rejects(f.send(text, extra), { code: 'SUBAGENT_BINDING_CHANGED' });
  }
  const edit = (await f.send('@agent-reader', { ...extra, mode: 'edit' })).run;
  assert.ok(edit);
  assert.deepEqual(edit.subagentBindings, [selection]);
  f.finish(edit);
  await assert.rejects(
    f.send('@agent-reader', {
      subagentSelections: [{ ...selection, source: 'user_file' }, selection],
    }),
    { code: 'SUBAGENT_BINDING_CHANGED' },
  );
  await assert.rejects(
    f.send('@agent-reader', {
      subagentSelections: [{ ...selection, tools: ['Write'] }],
    }),
    { name: 'ZodError' },
  );
  const file = (await f.send('@./agent-reader')).run;
  assert.ok(file);
  assert.equal(file.subagentBindings, undefined);
  f.finish(file);
  f.agents.create(f.projectId, { name: 'auditor', instructions: 'Audit', capabilities: ['read'] });
  const { run } = await f.send('@agent-auditor @agent-reader @agent-reader', extra);
  assert.ok(run);
  assert.deepEqual(
    run.subagentBindings?.find(({ slug }) => slug === 'reader'),
    selection,
  );
  assert.ok(run.subagentBindings?.some(({ slug }) => slug === 'auditor'));
  assert.equal(run.subagentBindings?.length, 2);
  const queued = await f.send('@agent-reader', extra);
  assert.ok(queued.queuedMessage);
  const item = f.messageQueue.pending(f.sessionId, queued.queuedMessage.id);
  assert.ok(item);
  const intent = queuedIntent.parse(item.intent);
  assert.equal('subagentSelections' in intent.request, false);
  assert.deepEqual(intent.subagentBindings, [selection]);
});

test('a picked Profile cannot silently upgrade before send', async (t) => {
  const f = await fixture(t);
  const card = f.agents.create(f.projectId, {
    name: 'auditor',
    instructions: 'Audit',
    capabilities: ['read'],
  });
  const selection = await pickRole(f, 'auditor');
  f.agents.update(f.projectId, card.id, {
    baseRevisionId: card.revisionId,
    config: { ...card.config, instructions: 'Changed' },
  });
  await assert.rejects(f.send('@agent-auditor', { subagentSelections: [selection] }), {
    code: 'SUBAGENT_BINDING_CHANGED',
  });
  assert.equal(f.starts.length, 0);
});

test('a mention is never inserted live, including legacy messages, and starts as a separate run', async (t) => {
  const f = await fixture(t);
  const { run } = await f.send('first');
  assert.ok(run);
  const item = await f.enqueue('@agent-reader');
  assert.equal(f.live.insertionMode(item, run), 'priority');
  const intent = queuedIntent.parse(item.intent);
  assert.equal(intent.subagentBindings?.[0]?.source, 'project_file');
  const legacy = { ...item, intent: { ...intent, subagentBindings: undefined } };
  assert.equal(f.live.insertionAction(legacy, run), 'priority');
  await assert.rejects(f.live.insertLive(legacy, run, 'now'), { code: 'LIVE_INPUT_UNAVAILABLE' });
  assert.equal(f.messageQueue.pending(f.sessionId, item.id)?.delivery, null);
  assert.equal(f.live.insertionMode(await f.enqueue('`@agent-reader`'), run), 'live');
  f.finish(run);
  const next = await f.start(f.sessionId, undefined, null, item);
  assert.deepEqual(next.run?.subagentBindings, intent.subagentBindings);
  assert.equal(f.starts.length, 2);
});

for (const change of ['version', 'source', 'id', 'missing', 'new'] as const) {
  test(`queue rejects ${change} drift before consuming or dispatching`, async (t) => {
    const f = await fixture(t);
    const { run } = await f.send('first');
    assert.ok(run);
    if (change === 'new') await rm(f.file);
    const item = await f.enqueue('@agent-reader');
    if (change === 'new') {
      assert.deepEqual(queuedIntent.parse(item.intent).subagentBindings, []);
      await writeFile(f.file, role);
    } else if (change === 'source') await rename(f.file, join(f.user, 'role.md'));
    else if (change === 'id') await rename(f.file, join(f.path, '.claude', 'agents', 'other.md'));
    else if (change === 'missing') await rm(f.file);
    else await writeFile(f.file, role + ' Changed.');
    f.finish(run);
    await assert.rejects(f.start(f.sessionId, undefined, null, item), {
      code: 'SUBAGENT_BINDING_CHANGED',
    });
    assert.ok(f.messageQueue.pending(f.sessionId, item.id));
    assert.equal(f.starts.length, 1);
  });
}

test('SDK assembly rejects a role replaced after the run was accepted', async (t) => {
  const f = await fixture(t);
  const { run } = await f.send('@agent-reader');
  assert.ok(run);
  await writeFile(f.file, role + ' New body.');
  await assert.rejects(
    resolveRunSubagents({
      projectId: f.projectId,
      projectRoot: f.path,
      workingDirectory: f.path,
      prompt: run.prompt,
      mode: 'readonly',
      parentTools: ['Read'],
      expectedBindings: run.subagentBindings,
    }),
    { code: 'SUBAGENT_BINDING_CHANGED' },
  );
});

test('a Profile revision changed during workspace resolution cannot replace the submitted target', async (t) => {
  const f = await fixture(t);
  const card = f.agents.create(f.projectId, {
    name: 'auditor',
    instructions: 'Audit',
    capabilities: ['read'],
  });
  const pending = f.send('@agent-auditor');
  f.agents.update(f.projectId, card.id, {
    baseRevisionId: card.revisionId,
    config: { ...card.config, instructions: 'Changed' },
  });
  await assert.rejects(pending, { code: 'SUBAGENT_BINDING_CHANGED' });
  assert.equal(f.starts.length, 0);
});

test('archiving a Profile during catalog scan invalidates SDK assembly', async (t) => {
  const f = await fixture(t);
  const card = f.agents.create(f.projectId, {
    name: 'auditor',
    instructions: 'Audit',
    capabilities: ['read'],
  });
  const { run } = await f.send('@agent-auditor');
  assert.ok(run);
  const pending = resolveRunSubagents({
    projectId: f.projectId,
    projectRoot: f.path,
    workingDirectory: f.path,
    prompt: run.prompt,
    mode: 'readonly',
    parentTools: ['Read'],
    expectedBindings: run.subagentBindings,
    listProfiles: (id) => f.agents.list(id),
  });
  f.agents.archive(f.projectId, card.id, card.revisionId);
  await assert.rejects(pending, { code: 'SUBAGENT_BINDING_CHANGED' });
});

test('queued Profile cannot switch to a new revision under the same name', async (t) => {
  const f = await fixture(t);
  const card = f.agents.create(f.projectId, {
    name: 'auditor',
    instructions: 'Audit',
    capabilities: ['read'],
  });
  const { run } = await f.send('first');
  assert.ok(run);
  const item = await f.enqueue('@agent-auditor');
  f.agents.update(f.projectId, card.id, {
    baseRevisionId: card.revisionId,
    config: { ...card.config, instructions: 'Changed' },
  });
  f.finish(run);
  await assert.rejects(f.start(f.sessionId, undefined, null, item), {
    code: 'SUBAGENT_BINDING_CHANGED',
  });
  assert.ok(f.messageQueue.pending(f.sessionId, item.id));
});

test('unavailable targets stay empty; controlled edit binds and scheduled sessions do not', async (t) => {
  const f = await fixture(t);
  const { run } = await f.send('@agent-unknown');
  assert.ok(run);
  assert.deepEqual(run.subagentBindings, []);
  f.finish(run);
  const edit = (await f.send('@agent-reader', { mode: 'edit' })).run;
  assert.ok(edit);
  assert.deepEqual(edit.subagentBindings, [await pickRole(f, 'reader')]);
  f.finish(edit);
  f.store.update('sessions', f.sessionId, { origin: 'schedule' });
  assert.equal((await f.send('@agent-reader')).run?.subagentBindings, undefined);
});

test('attached Codex permits ordinary steering but never inserts an explicit role mention', async (t) => {
  const f = await fixture(t);
  assert.ok(
    f.store.interop.createBinding({
      sessionId: f.sessionId,
      engine: 'codex',
      scope: { kind: 'workspace', projectId: f.projectId },
      nativeSessionId: 'fixture-thread',
      generation: 0,
    }),
  );
  const { run } = await f.send('first');
  assert.ok(run);
  const ordinary = await f.enqueue('ordinary');
  const mention = await f.enqueue('@agent-reader');
  assert.equal(f.live.insertionMode(ordinary, run), 'live');
  assert.equal(f.live.insertionMode(mention, run), undefined);
  assert.equal(f.live.insertionAction(mention, run), undefined);
  assert.equal(queuedIntent.parse(mention.intent).subagentBindings, undefined);
  await assert.rejects(f.live.insertLive(mention, run, 'now'), { code: 'LIVE_INPUT_UNAVAILABLE' });
  assert.equal(f.messageQueue.pending(f.sessionId, mention.id)?.delivery, null);
});

test('diagnostic text and delegated payloads never activate a mentioned role', async (t) => {
  const f = await fixture(t);
  for (const origin of [
    { validateDiagnostic() {} },
    { delegation: { validate() {}, accept() {} } },
  ]) {
    const { run } = await f.start(
      f.sessionId,
      { text: 'payload @agent-reader', idempotencyKey: randomUUID() },
      null,
      undefined,
      origin,
    );
    assert.ok(run);
    assert.equal(run.subagentBindings, undefined);
    assert.equal(run.literalInitialPrompt, true);
    f.finish(run);
  }
});

for (const options of [
  { executionPreference: 'project-v1' },
  { executionPreference: 'project-v1', approvalMode: 'automatic' },
  { executionPreference: 'native-v1' },
] as const) {
  test(`natural delegation checks role version and revocation: ${JSON.stringify(options)}`, async (t) => {
    const f = await fixture(t, options.executionPreference === 'native-v1');
    const picked = await pickRole(f, 'reader');
    const text = '把读取首行的任务分配给合适的子代理';
    const noGrant = (await f.send(text, { mode: 'edit', ...options })).run;
    assert.ok(noGrant);
    assert.equal(noGrant.subagentBindings, undefined);
    f.finish(noGrant);
    f.store.update('projects', f.projectId, { autoSubagents: [picked] });
    const accepted = (await f.send(text, { mode: 'edit', ...options })).run;
    assert.ok(accepted);
    assert.equal(accepted.executor, options.executionPreference);
    if ('approvalMode' in options) assert.equal(accepted.approvalMode, options.approvalMode);
    assert.deepEqual(accepted.subagentBindings, [picked]);
    const resolve = () =>
      resolveRunSubagents({
        projectId: f.projectId,
        projectRoot: f.path,
        workingDirectory: f.path,
        prompt: text,
        mode: 'edit',
        parentTools: ['Read', 'Write', 'Bash'],
        expectedBindings: accepted.subagentBindings,
        grants: () => f.store.get('projects', f.projectId).autoSubagents ?? [],
      });
    const candidate = await resolve();
    assert.deepEqual(candidate.requested, []);
    assert.deepEqual(candidate.automatic, ['reader']);
    assert.deepEqual(candidate.agents.reader?.tools, ['Read']);
    const verify = candidate.guards.get('reader');
    assert.ok(verify);
    verify();
    f.store.update('projects', f.projectId, { autoSubagents: [] });
    assert.throws(verify);
    assert.deepEqual((await resolve()).automatic, []);
    f.store.update('projects', f.projectId, { autoSubagents: [picked] });
    await writeFile(f.file, role + 'Changed');
    assert.throws(verify);
    assert.deepEqual((await resolve()).automatic, []);
  });
}
test('automatic Profile revisions stay optional and do not transfer to a queued turn', async (t) => {
  const f = await fixture(t);
  const config = {
    name: 'auditor',
    description: 'Read project',
    mode: 'readonly',
    allowAutoDelegate: true,
    instructions: 'Audit',
    capabilities: ['read'],
  };
  const card = f.agents.create(f.projectId, config);
  const { run } = await f.send('请分配给合适的角色', { mode: 'edit' });
  assert.ok(run);
  assert.equal(run.subagentBindings?.[0]?.version, card.revisionId);
  const pending = await f.enqueue('继续');
  const resolve = (r: Run) =>
    resolveRunSubagents({
      projectId: f.projectId,
      projectRoot: f.path,
      workingDirectory: f.path,
      prompt: r.prompt,
      mode: r.mode,
      parentTools: ['Read', 'Bash'],
      expectedBindings: r.subagentBindings,
      grants: () => [],
      listProfiles: (id) => f.agents.list(id),
    });
  const first = await resolve(run);
  assert.deepEqual(first.requested, []);
  assert.deepEqual(first.automatic, ['auditor']);
  const check = first.profileGuards.get('auditor');
  assert.ok(check);
  check.verify();
  f.agents.update(f.projectId, card.id, {
    baseRevisionId: card.revisionId,
    config: { ...config, instructions: 'New revision' },
  });
  assert.throws(() => check.verify());
  f.finish(run);
  const next = await f.start(f.sessionId, undefined, null, pending);
  assert.ok(next.run);
  assert.deepEqual((await resolve(next.run)).automatic, []);
});

test('named roles remain required while queue replay retains only accepted optional versions', async (t) => {
  const f = await fixture(t);
  const picked = await pickRole(f, 'reader');
  const optionalFile = join(f.path, '.claude', 'agents', 'optional.md');
  await writeFile(optionalFile, role.replace('name: reader', 'name: optional'));
  const optional = await pickRole(f, 'optional');
  f.store.update('projects', f.projectId, { autoSubagents: [picked, optional] });
  const text = '@agent-reader 查首行，再找一个人查测试';
  const { run } = await f.send(text);
  assert.ok(run);
  assert.deepEqual(run.subagentBindings, [optional, picked]);
  const resolve = (current: Run) =>
    resolveRunSubagents({
      projectId: f.projectId,
      projectRoot: f.path,
      workingDirectory: f.path,
      prompt: text,
      mode: current.mode,
      parentTools: ['Read'],
      expectedBindings: current.subagentBindings,
      grants: () => f.store.get('projects', f.projectId).autoSubagents ?? [],
    });
  const initial = await resolve(run);
  assert.deepEqual(initial.requested, ['reader']);
  assert.deepEqual(initial.automatic, ['optional']);
  assert.deepEqual(initial.unavailable, []);
  const pending = await f.enqueue(text);
  await writeFile(optionalFile, role.replace('name: reader', 'name: optional') + ' new version');
  const changed = await pickRole(f, 'optional');
  f.store.update('projects', f.projectId, { autoSubagents: [changed] });
  f.finish(run);
  const next = await f.start(f.sessionId, undefined, null, pending);
  assert.ok(next.run);
  assert.deepEqual(next.run.subagentBindings, [optional, picked]);
  const restarted = await resolve(next.run);
  assert.deepEqual(restarted.requested, ['reader']);
  assert.deepEqual(restarted.automatic, []);
  assert.deepEqual(restarted.unavailable, []);
});

test('rejected personal links do not disable verified project files; unsafe project scans still block', async (t) => {
  const f = await fixture(t);
  const picked = await pickRole(f, 'reader');
  f.store.update('projects', f.projectId, { autoSubagents: [picked] });
  await symlink(f.file, join(f.user, 'blocked.md'));
  const { run } = await f.send('请分配任务', { mode: 'edit' });
  assert.ok(run);
  assert.deepEqual(run.subagentBindings, [picked]);
  const resolve = () =>
    resolveRunSubagents({
      projectId: f.projectId,
      projectRoot: f.path,
      workingDirectory: f.path,
      prompt: run.prompt,
      mode: run.mode,
      parentTools: ['Read'],
      expectedBindings: run.subagentBindings,
      grants: () => [picked],
    });
  assert.deepEqual((await resolve()).automatic, ['reader']);
  await symlink(f.file, join(f.path, '.claude', 'agents', 'blocked.md'));
  assert.deepEqual((await resolve()).automatic, []);
});
