/**
 * @file 验证外部引擎受控终端的附着代次、授权复查与用户 PTY 生命周期。
 * @implementation 在隔离 SQLite 和项目中运行真实 Bash、人工附着模拟端与可计数进程，覆盖工具目录和统一派发。
 * @updated 2027-01-01T02:43:47+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { now } from '#shared/errors.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import type { ToolExecutionContext } from '#server/modules/runs/capabilities/contract/types.js';
import { createToolDispatch } from '#server/modules/runs/capabilities/dispatch/index.js';
import { terminalTargetBaseline } from '#server/modules/runs/mcp-tools/terminal-tools.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';
import { createTerminalProcessProvider, TerminalManager } from '#server/modules/terminal/index.js';
import { createInventoryHost } from '../../scripts/checks/agent-interop/workbench-audit.mjs';
import { terminalFixture } from '../fixtures/terminal-fixture.js';
import { processDoubleProvider, TerminalSink, until } from '../fixtures/terminal-process-double.js';

const arithmetic = {
  actions: [{ type: 'text', value: 'printf "result=%s\\n" "$((700+43))"', appendEnter: true }],
  pattern: 'result=743',
  timeoutMs: 3000,
};
const input = { actions: [{ type: 'text', value: 'sample' }], settleMs: 0 };

async function setup(t: TestContext, real = false) {
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const manager = new TerminalManager({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: real
      ? createTerminalProcessProvider({
          shell: '/bin/bash',
          environment: {
            HOME: f.base,
            PATH: '/usr/bin:/bin',
            HISTFILE: '/dev/null',
            PS1: 'test$ ',
          },
        })
      : fake.provider,
  });
  const controller = new AbortController();
  t.after(async () => {
    controller.abort();
    await manager.shutdown();
    await f.dispose();
  });
  const sessionId = f.session.id;
  const projectId = f.project.id;
  const base = createInventoryHost(true, projectId);
  const run = f.store.put('runs', { ...base.run, id: randomUUID(), sessionId, mode: 'edit' });
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const current = () => f.store.get('runs', run.id);
  const ctx: ToolExecutionContext = {
    signal: controller.signal,
    sessionId,
    runId: run.id,
    generation: 3,
    toolCallId: randomUUID(),
    actor: { kind: 'main' },
    scope: { kind: 'workspace', projectId },
  };
  const state = {
    enabled: true,
    command: true,
    approvals: 0,
    onApproval: async () => {},
  };
  const host: RunMcpToolHost = {
    ...base,
    run,
    native: true,
    terminals: manager,
    signal: controller.signal,
    toolContext,
    toolSignal: () => toolContext.getStore() ?? controller.signal,
    verifyCurrent: () => controller.signal.throwIfAborted(),
    verifyDispatch: async () => {},
    getCurrentRun: current,
    allowed: (capability) => capability === 'read' || (capability === 'command' && state.command),
    isPluginEnabled: () => state.enabled,
    getTool: (id) => ({
      id,
      sessionId,
      runId: run.id,
      name: 'mcp__atelier__terminal_input',
      status: 'running',
      inputSummary: '',
      output: '',
      startedAt: now(),
      endedAt: null,
    }),
    approve: async (operation) => {
      state.approvals++;
      await state.onApproval();
      return { status: 'allowed', toolCallId: operation.toolCallId, runId: run.id, sessionId };
    },
  };
  const tools = buildRunToolCatalog(host).tools;
  const call = (name: string, args: Record<string, unknown>, context = ctx) => {
    const tool = tools.get(name);
    assert.ok(tool, name);
    return tool.handler(tool.parseArguments(args), context);
  };
  async function create(title?: string) {
    const terminalId = randomUUID();
    await manager.create(sessionId, {
      runtimeId: manager.capabilities().runtimeId,
      terminalId,
      expectedWorkspaceId: null,
      title,
      cols: 120,
      rows: 24,
    });
    return terminalId;
  }
  async function attach(terminalId: string) {
    const sink = new TerminalSink();
    const attachment = manager.attach(sessionId, terminalId, sink);
    const snapshot = await sink.frame('snapshot');
    await attachment.receive({
      type: 'ready',
      attachmentId: attachment.attachmentId,
      seq: snapshot.seq,
    });
    return attachment;
  }
  const terminalId = await create();
  const observe = () => call('terminal_snapshot', { terminalId });
  const write = (context = ctx) => call('terminal_input', { terminalId, ...input }, context);
  return {
    ...f,
    fake,
    ctx,
    state,
    manager,
    call,
    host,
    current,
    create,
    attach,
    terminalId,
    observe,
    write,
  };
}

test('external input needs an observed ready attachment and a proven main actor', async (t) => {
  const f = await setup(t);
  await assert.rejects(f.write());
  const attachment = await f.attach(f.terminalId);
  await assert.rejects(f.write());
  await f.observe();
  for (const actor of [{ kind: 'unknown' }, { kind: 'subagent', subagentId: 'child' }] as const)
    await assert.rejects(f.write({ ...f.ctx, actor }));
  await assert.rejects(f.write({ ...f.ctx, sessionId: randomUUID() }));
  await assert.rejects(f.write({ ...f.ctx, generation: 4 }));
  attachment.detach();
  await assert.rejects(f.write());
  await assert.rejects(f.observe());
  await f.attach(f.terminalId);
  await assert.rejects(f.write());
  await f.observe();
  f.host.approve = async () => ({ status: 'denied' });
  await assert.rejects(f.write());
  assert.equal(f.state.approvals, 0);
  assert.deepEqual(f.fake.processes[0]?.writes, []);
});

test('approval cannot cross reconnect, human input, revocation or session and run changes', async (t) => {
  const f = await setup(t);
  let attachment = await f.attach(f.terminalId);
  const proc = f.fake.processes[0];
  assert.ok(proc);
  const run = f.current();
  for (const change of [
    'reconnect',
    'plugin',
    'permission',
    'readonly',
    'retry',
    'session',
    'user',
  ]) {
    await f.observe();
    f.state.onApproval = async () => {
      if (change === 'reconnect') attachment = await f.attach(f.terminalId);
      if (change === 'plugin') f.state.enabled = false;
      if (change === 'permission') f.state.command = false;
      if (change === 'readonly') f.store.update('runs', run.id, { mode: 'readonly' });
      if (change === 'retry') f.store.update('runs', run.id, { retryOf: 'previous' });
      if (change === 'session') f.host.getCurrentRun = () => ({ ...run, sessionId: randomUUID() });
      if (change === 'user')
        await attachment.receive({
          type: 'input',
          attachmentId: attachment.attachmentId,
          inputSeq: 1,
          payload: { encoding: 'utf8', data: 'human' },
        });
    };
    await assert.rejects(f.write(), change);
    assert.deepEqual(proc.writes, change === 'user' ? ['human'] : [], change);
    f.state.enabled = f.state.command = true;
    f.host.getCurrentRun = f.current;
    f.store.update('runs', run.id, { mode: 'edit', retryOf: null });
  }
  assert.equal(f.state.approvals, 7);
});

test('password prompts, busy commands and mid-batch takeover protect the process', async (t) => {
  const f = await setup(t);
  const attachment = await f.attach(f.terminalId);
  const proc = f.fake.processes[0];
  assert.ok(proc);
  proc.output('\x1b]133;C\x07running');
  await f.observe();
  assert.match(JSON.stringify(await f.write()), /"reason":"busy"/);
  proc.output('\r\nPassword: ');
  await f.observe();
  assert.match(JSON.stringify(await f.write()), /"reason":"awaiting_password"/);
  assert.deepEqual(proc.writes, []);
  assert.equal(f.state.approvals, 0);
  proc.output('\r\n\x1b]133;A\x07prompt$ ');
  await f.observe();
  const typing = f.call('terminal_input', {
    terminalId: f.terminalId,
    actions: [{ type: 'text', value: 'abc', delayMs: 100 }],
    settleMs: 0,
  });
  await until(() => proc.writes.length > 0);
  attachment.detach();
  await assert.rejects(typing, { code: 'RUN_STOPPED' });
  assert.deepEqual(proc.writes, ['a']);
});

test('password cues during approval and delayed input stop subsequent bytes', async (t) => {
  const f = await setup(t);
  const terminalId = await f.create('password=private-title');
  await f.attach(terminalId);
  const proc = f.fake.processes[0];
  assert.ok(proc);
  const read = () => f.call('terminal_snapshot', { terminalId });
  await read();
  f.state.onApproval = async () => {
    proc.output('Password: ');
  };
  const interrupt = await f.call('terminal_input', {
    terminalId,
    actions: [{ type: 'key', key: 'Ctrl+C' }],
    settleMs: 0,
  });
  assert.match(JSON.stringify(interrupt), /awaiting_password/);
  assert.deepEqual(proc.writes, []);
  proc.output('\r\nready$ ');
  await read();
  f.state.onApproval = async () => {};
  const typing = f.call('terminal_input', {
    terminalId,
    actions: [{ type: 'text', value: 'abc', delayMs: 100 }],
    settleMs: 0,
  });
  await until(() => proc.writes.length > 0);
  proc.output('\r\nPassword: ');
  assert.match(JSON.stringify(await typing), /awaiting_password/);
  assert.deepEqual(proc.writes, ['a']);
  assert.doesNotMatch(
    JSON.stringify([await read(), await f.call('terminal_list', {})]),
    /private-title/,
  );
});

test('snapshot and wait discard stale attachments and redact credentials before matching', async (t) => {
  const f = await setup(t);
  const first = await f.attach(f.terminalId);
  const proc = f.fake.processes[0];
  assert.ok(proc);
  proc.output('password=secret-value\r\n');
  const read = await f.call('terminal_snapshot', {
    terminalId: f.terminalId,
    pattern: 'secret-value',
    timeoutMs: 100,
  });
  assert.doesNotMatch(JSON.stringify(read), /secret-value|"matched":true/);
  assert.doesNotMatch(
    JSON.stringify(await f.call('terminal_list', {})),
    new RegExp(first.attachmentId),
  );
  for (const name of ['terminal_snapshot', 'terminal_wait_any']) {
    const targets =
      name === 'terminal_snapshot'
        ? { terminalId: f.terminalId }
        : { targets: [{ terminalId: f.terminalId }] };
    const read = f.call(name, { ...targets, pattern: 'signal' + name });
    await tick();
    await f.attach(f.terminalId);
    proc.output('signal' + name);
    await assert.rejects(read);
  }
});

test(
  'real PTYs run only the approved arithmetic command and survive cancellation of a wait',
  { skip: process.platform !== 'linux', timeout: 15000 },
  async (t) => {
    const f = await setup(t, true);
    const { host, ctx, terminalId, store } = f;
    const second = await f.create();
    await f.attach(terminalId);
    await f.attach(second);
    const permissions = new PermissionService(store, 3000);
    const dispatch = createToolDispatch({
      signal: ctx.signal,
      workingDirectory: f.project.path,
      permissions,
      getCurrentRun: f.current,
      resolve: () => ({
        sessionId: ctx.sessionId,
        runId: ctx.runId,
        engine: 'codex',
        generation: ctx.generation,
        actor: ctx.actor,
        scope: ctx.scope,
      }),
      permissionStatus: (id) => {
        const permission = store.get('tools', id).permissionId;
        return permission ? store.get('permissions', permission).status : undefined;
      },
      event: () => {},
      authorize: (tool) => tool,
      verifyTarget: async (tool, args, context) =>
        tool.publicName === 'terminal_input'
          ? terminalTargetBaseline(f.manager, args, context)
          : ctx.sessionId,
      prepareApproval: () => 'handler',
      tools: (approve) =>
        buildRunToolCatalog({ ...host, approve, getTool: (id) => store.get('tools', id) }).tools,
      recorder: {
        pagedOutputIds: new Set(),
        createTool: (id, name, args) =>
          store.put('tools', { ...host.getTool(id), name, inputSummary: JSON.stringify(args) }),
        finishTool: (id, status, output) =>
          store.update('tools', id, {
            status: status === true ? 'succeeded' : 'failed',
            output,
            endedAt: now(),
          }),
      },
    });
    t.after(() => dispatch.close());
    let seq = 0;
    const call = (name: string, args: Record<string, unknown>) =>
      dispatch.call({ requestId: ++seq, name, arguments: args });
    const observe = () => call('terminal_snapshot', { terminalId });
    const targets = [{ terminalId }, { terminalId: second }];
    assert.equal((await observe()).status, 'succeeded');
    const command = { ...arithmetic, terminalId };
    for (const decision of ['deny', 'allow'] as const) {
      const result = call('terminal_input', command);
      await tick();
      const pending = store.repos.permissions.listPendingByRun(ctx.runId)[0];
      assert.ok(pending);
      assert.match(pending.command ?? '', /700\+43/);
      await permissions.decide(pending.id, decision, pending.version);
      const receipt = await result;
      if (decision === 'deny') {
        assert.equal(receipt.status, 'denied');
        assert.doesNotMatch((await observe()).summary, /700\+43/);
      } else {
        assert.equal(receipt.status, 'succeeded');
        assert.match(receipt.summary, /result=743/);
      }
    }
    const outcome = await call('terminal_wait_any', { targets, pattern: 'result=743' });
    assert.equal(outcome.status, 'succeeded');
    assert.match(outcome.summary, new RegExp('"triggeredTerminalId":"' + terminalId + '"'));
    assert.match(outcome.summary, /result=743/);
    const waiting = call('terminal_wait_any', { targets, pattern: 'absent', timeoutMs: 60000 });
    await tick();
    dispatch.cancel(seq);
    assert.equal((await waiting).status, 'canceled');
    assert.match((await observe()).summary, /result=743/);
    assert.deepEqual(
      f.manager.listForAgent(ctx.sessionId).map((item) => item.state),
      ['running', 'running'],
    );
  },
);
