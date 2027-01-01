/**
 * @file 回归点名接收、SDK 装配和子任务执行之间的身份与附件隔离。
 * @implementation 使用临时 SQLite、真实 Profile 和运行钩子，手动送入 SDK 任务帧，分阶段撤权。
 * @updated 2027-01-01T00:31:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { AgentProfiles } from '#server/infra/agent/profiles.js';
import { SubagentRun } from '#server/infra/agent/subagent-run.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { ProjectExtensions } from '#server/infra/skills/extensions.js';
import { bindProposalInvestigation } from '#server/modules/runs/plan/investigation.js';
import { createStoredTranscriptLedger } from '#server/modules/runs/run-transcript-ledger.js';
import { LiveTurnCoordinator } from '#server/modules/runs/sdk/turn-coordinator.js';
import { createRunToolHooks } from '#server/modules/runs/tools/hooks.js';
import { ToolInvocationGate } from '#server/modules/runs/tools/invocation-gate.js';
import { prepareSubagentBindings, resolveRunSubagents } from '#server/modules/subagents/index.js';
import { Store } from '#server/store.js';
import { emptyDraft, now, type Run } from '#shared/types.js';

const changed = { code: 'SUBAGENT_BINDING_CHANGED' };
const spawn = (subagent_type: string) => ({ description: 'Review', prompt: 'Read', subagent_type });

async function fixture(t: TestContext, native = false) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-role-guard-'));
  const workspace = join(root, 'project');
  const env = {
    ATELIER_USER_CLAUDE_AGENTS_DIR: join(root, 'personal'),
    ATELIER_ENABLE_PLAN_SUBAGENTS: '1',
    ATELIER_DISABLE_SUBAGENTS: '0',
  };
  const previous = Object.keys(env).map((key) => [key, process.env[key]] as const);
  Object.assign(process.env, env);
  const store = new Store(join(root, 'data'));
  t.after(async () => {
    for (const [key, value] of previous)
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  const directory = join(workspace, '.claude', 'agents');
  await mkdir(directory, { recursive: true });
  const role = join(directory, 'reader.md');
  await writeFile(role, '---\nname: reader\ndescription: Read\ntools: Read, Grep\n---\nReview.');
  const sample = join(workspace, 'sample.txt');
  await writeFile(sample, 'PROJECT');
  const projectId = randomUUID();
  const sessionId = randomUUID();
  store.put('projects', {
    id: projectId,
    name: 'P',
    path: workspace,
    branch: '',
    available: true,
    createdAt: now(),
  });
  const session = store.put('sessions', {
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
  const profiles = new AgentProfiles(store, new ProjectExtensions(store));
  const auditor = profiles.create(projectId, {
    name: 'auditor',
    instructions: 'Audit',
    capabilities: ['read'],
  });
  profiles.create(projectId, {
    name: 'docs',
    instructions: 'Inspect',
    capabilities: ['read', 'attachments'],
  });
  const listProfiles = () => profiles.list(projectId);
  const prompt = '@agent-auditor @agent-reader @agent-docs';
  const run: Run = {
    id: randomUUID(),
    projectId,
    sessionId,
    prompt,
    mode: 'readonly',
    executor: native ? 'native-v1' : 'project-v1',
    workspacePath: workspace,
    status: 'running',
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
    config: {
      gateway: 'http://127.0.0.1',
      model: 'fixture',
      limitExecution: true,
      maxTurns: 5,
      timeoutMs: 25000,
    },
  };
  const subagents = new SubagentRun(run, 'sdk', native, store, () => {});
  const input = { projectId, projectRoot: workspace, workingDirectory: workspace, mode: run.mode };
  const exploreTools = ['Read', 'Grep'];
  const prepare = () =>
    prepareSubagentBindings(
      { purpose: 'plan-proposal', mode: 'readonly', text: prompt },
      session,
      'project-v1',
      listProfiles,
    );
  const plan = (subagentBindings?: Run['subagentBindings']) =>
    bindProposalInvestigation(
      store,
      { ...run, purpose: 'plan-proposal', subagentBindings },
      workspace,
      { subagents, exploreTools, listProfiles },
    );
  async function assemble() {
    const files = new FileRecords(store);
    const file = await files.upload(
      sessionId,
      'document.txt',
      Buffer.from('PRIVATE').toString('base64'),
    );
    const document = files.attachmentFile(file.id, sessionId).path;
    store.put('runs', { ...run, attachmentIds: [file.id] });
    subagents.bindDelegation(
      await resolveRunSubagents({ ...input, prompt, listProfiles, parentTools: exploreTools }),
    );
    const signal = new AbortController().signal;
    const calls: string[] = [];
    const hooks = createRunToolHooks({
      run,
      projectId,
      sessionId,
      workingDirectory: workspace,
      native,
      delegate: true,
      sdkSessionId: 'sdk',
      signal,
      store,
      files,
      documentPaths: new Map([[document, file.id]]),
      candidates: new Map(),
      skillCalls: new Map(),
      verifyCurrent() {},
      updatePlan() {},
      allowed: () => true,
      subagents,
      turn: new LiveTurnCoordinator({
        native,
        sdkSessionId: 'sdk',
        signal,
        liveInput: {},
        runningTools: new Map(),
        subagents,
        blockedByLocalWork: () => false,
        persistInput() {},
        publishInput() {},
        acknowledgeTranscriptInput() {},
        event() {},
      }),
      ledger: createStoredTranscriptLedger(store, run),
      toolGate: new ToolInvocationGate(),
      mcpInputs: new Map(),
      exploreTools,
      workerTools: exploreTools,
      pagedOutputIds: new Set(),
      appToolId: (id) => `${run.id}:${id}`,
      createTool(id, name) {
        calls.push(name);
        return {
          id,
          runId: run.id,
          sessionId,
          name,
          inputSummary: '',
          status: 'running',
          output: '',
          startedAt: now(),
          endedAt: null,
        };
      },
      finishTool: () => undefined,
      finishWithBashLog: async () => undefined,
      finishBashTask: async () => {},
      feedbackFor: () => undefined,
      cleanError: String,
    });
    const pre = hooks.PreToolUse[0]?.hooks[0];
    assert.ok(pre);
    const check = async (agent_id: string | undefined, file_path: string, grep = false) => {
      const id = randomUUID();
      const result = await pre(
        {
          hook_event_name: 'PreToolUse',
          session_id: 'sdk',
          transcript_path: '',
          cwd: workspace,
          agent_id,
          tool_use_id: id,
          tool_name: grep ? 'Grep' : 'Read',
          tool_input: grep ? { pattern: 'PRIVATE', path: file_path } : { file_path },
        },
        id,
        { signal },
      );
      assert.ok(
        'hookSpecificOutput' in result && result.hookSpecificOutput?.hookEventName === 'PreToolUse',
      );
      return result.hookSpecificOutput.permissionDecision;
    };
    return { document, check, calls };
  }
  function start(name: string) {
    subagents.reserve(`${run.id}:${name}`, name, spawn(name));
    subagents.started({
      session_id: 'sdk',
      task_id: name,
      task_type: 'local_agent',
      tool_use_id: name,
    });
  }
  function revoke(archive: boolean) {
    if (archive) profiles.archive(projectId, auditor.id, auditor.revisionId);
    else
      profiles.update(projectId, auditor.id, {
        baseRevisionId: auditor.revisionId,
        config: { ...auditor.config, instructions: 'New' },
      });
  }
  return { assemble, subagents, start, revoke, sample, run, prepare, plan, role, input };
}

for (const native of [false, true]) {
  test(`parent document views require an explicit dynamic attachment grant (native=${native})`, async (t) => {
    const f = await fixture(t, native);
    const { document, check } = await f.assemble();
    assert.equal(await check(undefined, document), 'allow');
    for (const name of ['atelier-explore', 'atelier-worker', 'docs', 'reader', 'auditor']) {
      f.start(name);
      assert.equal(await check(name, f.sample), 'allow');
      assert.equal(
        await check(name, document),
        ['reader', 'auditor'].includes(name) ? 'deny' : 'allow',
        name,
      );
    }
    const alias = join(f.input.workingDirectory, 'alias.txt');
    await symlink(document, alias);
    assert.equal(await check('reader', alias), 'deny');
    assert.equal(await check('reader', document, true), 'deny');
    const nested = join(f.input.workingDirectory, 'nested');
    await mkdir(nested);
    assert.equal(await check('reader', nested, true), 'allow');
    const hard = join(nested, 'hard.txt');
    await link(document, hard);
    assert.equal(await check('reader', nested, true), 'deny');
    assert.equal(await check('reader', hard), 'deny');
    assert.equal(await check('reader', hard, true), 'deny');
  });
}

for (const archive of [false, true]) {
  test(`Profile change after assembly prevents reservation (archive=${archive})`, async (t) => {
    const f = await fixture(t);
    await f.assemble();
    f.revoke(archive);
    assert.throws(() => f.start('auditor'), changed);
    assert.equal(f.subagents.active, false);
    f.start('docs');
  });
  test(`Profile change after launch denies subsequent tools (archive=${archive})`, async (t) => {
    const f = await fixture(t);
    const { check, calls } = await f.assemble();
    f.start('auditor');
    f.start('docs');
    f.subagents.endDelegationTurn();
    assert.equal(await check('auditor', f.sample), 'allow');
    f.revoke(archive);
    assert.equal(await check('auditor', f.sample), 'deny');
    assert.throws(() => f.subagents.actor('auditor'), changed);
    assert.equal(await check('docs', f.sample), 'allow');
    assert.deepEqual(calls, ['Read', 'Read']);
  });
}

test('revocation while a project read is validating blocks tool creation', async (t) => {
  const f = await fixture(t);
  const { check, calls } = await f.assemble();
  f.start('auditor');
  const pending = check('auditor', f.sample);
  await Promise.resolve();
  f.revoke(true);
  assert.equal(await pending, 'deny');
  assert.deepEqual(calls, []);
});

test('proposal investigation retains per-Profile guards after SDK assembly', async (t) => {
  const f = await fixture(t);
  const bindings = await f.prepare()?.resolve(f.input);
  const research = await f.plan(bindings);
  assert.ok(research?.agents.auditor);
  f.revoke(true);
  assert.throws(() => f.start('auditor'), changed);
});

test('proposal admission pins named Profiles before yielding and obeys both switches', async (t) => {
  const f = await fixture(t);
  process.env.ATELIER_ENABLE_PLAN_SUBAGENTS = '0';
  assert.equal(f.prepare(), undefined);
  process.env.ATELIER_ENABLE_PLAN_SUBAGENTS = '1';
  process.env.ATELIER_DISABLE_SUBAGENTS = '1';
  assert.equal(f.prepare(), undefined);
  process.env.ATELIER_DISABLE_SUBAGENTS = '0';
  const prepared = f.prepare();
  assert.ok(prepared);
  f.revoke(false);
  await assert.rejects(prepared.resolve(f.input), changed);
});

test('proposal investigation refuses missing and stale admission snapshots', async (t) => {
  const f = await fixture(t);
  await assert.rejects(f.plan(), changed);
  await assert.rejects(f.plan([]), changed);
  const bindings = await f.prepare()?.resolve(f.input);
  assert.equal(bindings?.length, 3);
  await writeFile(f.role, '---\nname: reader\ndescription: Read\ntools: Read\n---\nDifferent.');
  await assert.rejects(f.plan(bindings), changed);
});
