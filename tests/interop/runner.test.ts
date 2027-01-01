/**
 * @file 用隔离的 SQLite 数据根验证单轮引擎路由、原生权限与清理。
 * @implementation 复用 Claude 回环网关和 Codex 驱动，验证子任务生命周期、输出去重与归属、并发、恢复、审批、停止和未知存档引擎的关闭策略。
 * @updated 2027-01-01T20:35:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { emptyDraft, now, type Run } from '#shared/types.js';
import { Store } from '#server/store.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import { ClaudeAgentSdkAdapter } from '#server/modules/runs/sdk/runtime-adapter.js';

import { createServer } from 'node:http';
import { sendModelReply } from '../fixtures/subagent-gateway.js';
import { openCodexSession } from '#server/modules/runs/engines/codex/index.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import type { EngineFactories, EngineFactory } from '#server/modules/runs/engines/router/types.js';
import type { EngineEvent, EngineTurn } from '#shared/sessions/interop/index.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-engine-run-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'project');
  mkdirSync(project);
  const dir = join(root, 'data');
  const store = new Store(dir);
  store.put('projects', {
    id: 'project',
    path: project,
    name: 'test',
    branch: '',
    available: true,
    createdAt: now(),
  });
  for (const id of ['legacy', 'codex', 'acp', 'unknown']) {
    const session = {
      id,
      projectId: 'project',
      title: id,
      status: 'active' as const,
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    };
    // 模拟新版存档的未知引擎，不能通过当前版本的会话类型正常写入。
    if (id === 'unknown') Object.assign(session, { engine: 'future' });
    store.put('sessions', session);
    if (id === 'codex' || id === 'acp')
      assert.ok(
        store.interop.createBinding({
          sessionId: id,
          engine: id,
          scope: { kind: 'workspace', projectId: 'project' },
          nativeSessionId: null,
          generation: 0,
        }),
      );
  }
  t.after(() => {
    store.close();
  });
  return { root, dir, store, project };
}

function queued(store: Store, sessionId: string, changes: Partial<Run> = {}) {
  return store.put('runs', {
    id: randomUUID(),
    sessionId,
    projectId: 'project',
    mode: 'edit',
    status: 'queued',
    createdAt: now(),
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    prompt: 'hello',
    config: {
      gateway: 'http://127.0.0.1:1',
      model: 'gpt-fixture',
      limitExecution: true,
      timeoutMs: 15000,
      maxTurns: 5,
    },
    ...changes,
  });
}

class UnexpectedClaude extends ClaudeAgentSdkAdapter {
  starts = 0;
  override start(): never {
    this.starts++;
    throw new Error('unexpected Claude query');
  }
}

test('external and unknown engines require their own trusted factory before Claude setup', async (t) => {
  const { store } = fixture(t);
  const claude = new UnexpectedClaude();
  const runner = new AgentRunner(
    store,
    new PermissionService(store),
    new FileRecords(store),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    claude,
  );
  for (const sessionId of ['codex', 'acp', 'unknown']) {
    const run = queued(store, sessionId);
    await assert.rejects(runner.start(run, run.prompt), { code: 'ENGINE_UNAVAILABLE' });
    assert.equal(claude.starts, 0);
    assert.equal(store.list('messages').length, 0);
  }
  assert.equal(store.interop.binding('codex')?.generation, 0);
});

const capabilities = { resume: true, steer: false, approvals: true, mcp: [] };
function openRunner(
  t: TestContext,
  store: Store,
  factories: EngineFactories,
  claude?: ClaudeAgentSdkAdapter,
) {
  const permissions = new PermissionService(store, 10000);
  const runner = new AgentRunner(
    store,
    permissions,
    new FileRecords(store),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    claude,
    undefined,
    factories,
  );
  t.after(async () => {
    await runner.shutdown();
  });
  return { runner, permissions };
}
function protocol(root: string): EngineFactory {
  const executable = join(root, 'codex.mjs');
  writeFileSync(
    executable,
    '#!' +
      process.execPath +
      '\n' +
      String.raw`
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
const send=data=>process.stdout.write(JSON.stringify(data)+'\n');
const cwd=process.cwd(), thread={id:'thread',cwd,status:{type:'idle'}}, turn={id:'turn',status:'completed'};
const owner={threadId:thread.id,turnId:turn.id,itemId:'item'};
const event=(method,params)=>send({method,params:{...owner,...params}});
const delta=delta=>event('item/agentMessage/delta',{delta});
for await(const line of createInterface({input:process.stdin})){
 const {id,method,params,result}=JSON.parse(line);
 const reply=result=>send({id,result});
 if(method==='initialize')reply({userAgent:'atelier/0.180.0'});
 if(method==='account/read')reply({account:null,requiresOpenaiAuth:false});
 if(method==='thread/read')reply({thread});
 if(method==='thread/start'||method==='thread/resume'){
   if(method==='thread/resume')assert.equal(params.threadId,thread.id);
   reply({thread,cwd,sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'on-request',approvalsReviewer:'user'});
 }
 if(method==='thread/turns/list')reply({data:[turn],nextCursor:null});
 if(method==='turn/start'){
   delta(params.model);
   reply({turn:{...turn,status:'inProgress'}});
   event('thread/tokenUsage/updated',{tokenUsage:{last:{inputTokens:3,outputTokens:4}}});
   event('item/started',{item:{type:'commandExecution',id:'item'}});
   send({id:'ask',method:'item/commandExecution/requestApproval',params:{...owner,cwd,command:'echo fixture'}});
 }
 if(!method && id==='ask'){
   event('item/completed',{item:{type:'commandExecution',id:'item',status:result.decision==='accept'?'completed':'declined'}});
   delta(result.decision);
   event('turn/completed',{turn});
 }
 if(method==='turn/interrupt'){
   reply({}); delta('late');
   event('turn/completed',{turn:{...turn,status:'interrupted'}});
 }
}
`,
    { mode: 0o700 },
  );
  return async ({ binding, workingDirectory, toolHost }) => {
    assert.equal(binding.engine, 'codex');
    const host = toolHost(async () => assert.fail('no MCP invocation'));
    const { tools } = buildRunToolCatalog(host);
    assert.ok(tools.has('read_tool_output'));
    assert.equal(host.automaticApproval, false);
    const session = await openCodexSession({
      binding: { ...binding, engine: 'codex' },
      cwd: workingDirectory,
      executable,
      env: { HOME: root, CODEX_HOME: root, PATH: '/usr/bin:/bin' },
      timeoutMs: 2500,
    });
    return { ...session, capabilities, prepareApproval: () => 'command' };
  };
}

function pending(store: Store, run: Run) {
  return new Promise<
    NonNullable<ReturnType<typeof store.repos.permissions.listPendingByRun>[number]>
  >((resolve, reject) => {
    function check() {
      const item = store.repos.permissions.listPendingByRun(run.id)[0];
      if (item || store.get('runs', run.id).endedAt) {
        store.events.off('event', check);
        if (item) resolve(item);
        else reject(new Error('No approval: ' + JSON.stringify(store.get('runs', run.id))));
      }
    }
    store.events.on('event', check);
    check();
  });
}
function textOf(store: Store, run: Run) {
  return store
    .list('messages')
    .filter((m) => m.runId === run.id && m.role === 'assistant')
    .map((m) => m.text)
    .join('');
}
test(
  'legacy Claude fork and Codex run together with opposite decisions on the same project',
  { timeout: 30000 },
  async (t) => {
    const { store, root, project } = fixture(t);
    const { runner, permissions } = openRunner(t, store, { codex: protocol(root) });
    const target = join(project, 'fixture.txt');
    let n = 0;
    const gateway = createServer((req, res) => {
      req.resume();
      sendModelReply(
        res,
        'gpt-fixture',
        n++ === 0
          ? [{ name: 'Write', id: 'item', input: { file_path: target, content: 'fixture' } }]
          : 'CLAUDE_ONLY',
      );
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    t.after(() => {
      gateway.closeAllConnections();
      gateway.close();
    });
    const addr = gateway.address();
    assert.ok(addr && typeof addr === 'object');
    store.update('sessions', 'legacy', {
      fork: { sourceSessionId: 'old', sourceTitle: 'old', sourceMessageId: 'from' },
    });
    const initial = queued(store, 'legacy');
    const legacy = store.update('runs', initial.id, {
      config: { ...initial.config, gateway: 'http://127.0.0.1:' + addr.port },
    });
    const codex = queued(store, 'codex');
    const both = Promise.all([
      runner.start(legacy, legacy.prompt),
      runner.start(codex, codex.prompt),
    ]);
    const [left, right] = await Promise.all([pending(store, legacy), pending(store, codex)]);
    assert.notEqual(left.id, right.id);
    await permissions.decide(right.id, 'allow', right.version);
    assert.equal(store.get('permissions', left.id).status, 'pending');
    await permissions.decide(left.id, 'deny', left.version);
    await both;
    assert.equal(textOf(store, legacy), 'CLAUDE_ONLY');
    assert.equal(existsSync(target), false);
    assert.equal(textOf(store, codex), 'gpt-fixture\n\naccept');
    assert.equal(store.get('runs', codex.id).status, 'completed');
    const usage = store.get('runs', codex.id).usage;
    assert.equal(usage?.inputTokens, 3);
    assert.equal(usage?.costEstimateUsd, null);
    assert.equal(usage?.sdkEstimateUsd, null);
    assert.equal(store.interop.binding('codex')?.nativeSessionId, 'thread');
    assert.equal(store.get('sessions', 'codex').sdkSessionId, null);
    assert.equal(store.interop.binding('legacy'), undefined);
    assert.equal(existsSync(join(store.directory, 'sdk', 'codex')), false);
    assert.equal(store.repos.tools.listByRun(codex.id)[0]?.status, 'succeeded');
  },
);

test('stop cancels approvals and ignores late text, reopen resumes only the same thread with a changed model', async (t) => {
  const { store, root, dir } = fixture(t);
  const codex = protocol(root);
  const { runner, permissions } = openRunner(t, store, { codex }, new UnexpectedClaude());
  const run = queued(store, 'codex');
  const done = runner.start(run, run.prompt);
  const approval = await pending(store, run);
  assert.equal(runner.hasLiveInputSlot(run.id), false);
  await assert.rejects(runner.stopSubagent(run.id, 'unknown'), { code: 'SUBAGENT_NOT_ACTIVE' });
  runner.stop(run.id);
  runner.stop(run.id);
  await done;
  assert.equal(store.get('runs', run.id).status, 'stopped');
  assert.equal(store.get('permissions', approval.id).status, 'canceled');
  await assert.rejects(permissions.decide(approval.id, 'allow', approval.version));
  assert.equal(textOf(store, run), 'gpt-fixture');
  assert.equal(store.runHistory(run.id).events.filter((e) => e.type === 'run.finished').length, 1);
  await runner.shutdown();
  store.close();
  const reopened = new Store(dir);
  t.after(() => reopened.close());
  reopened.recover();
  const second = queued(reopened, 'codex', { config: { ...run.config, model: 'other-model' } });
  const next = openRunner(
    t,
    reopened,
    {
      codex: async (context) => {
        assert.equal(context.binding.generation, 2);
        assert.equal(context.binding.nativeSessionId, 'thread');
        return codex(context);
      },
    },
    new UnexpectedClaude(),
  );
  const again = next.runner.start(second, second.prompt);
  const item = await pending(reopened, second);
  await next.permissions.decide(item.id, 'deny', item.version);
  await again;
  assert.equal(textOf(reopened, second), 'other-model\n\ndecline');
  assert.equal(reopened.repos.tools.listByRun(second.id)[0]?.status, 'denied');
});

function playback(
  stream: (route: EngineTurn, signal: AbortSignal) => AsyncIterable<EngineEvent>,
): EngineFactory {
  return async ({ binding }) => ({
    binding: { ...binding, nativeSessionId: binding.sessionId + '-thread' },
    capabilities,
    run: (runId, _input, signal) =>
      stream(
        { sessionId: binding.sessionId, generation: binding.generation, turnId: 'turn', runId },
        signal,
      ),
    reply: () => false,
    close: async () => {},
  });
}

test('foreign frames, duplicates and late completion cannot override an interrupted stream', async (t) => {
  const { store } = fixture(t);
  const acp = playback(async function* (route) {
    yield { ...route, seq: 1, payload: { type: 'started' } };
    const frame = {
      ...route,
      seq: 2,
      payload: { type: 'message.delta', itemId: 'i', text: 'only' },
    } as const;
    yield { ...frame, generation: 0 };
    yield { ...frame, sessionId: 'legacy' };
    yield { ...frame, turnId: 'old' };
    yield { ...frame, runId: 'other' };
    yield frame;
    yield frame;
    yield { ...route, seq: 3, payload: { type: 'finished', status: 'interrupted' } };
    yield { ...route, seq: 4, payload: { type: 'finished', status: 'completed' } };
  });
  const { runner } = openRunner(t, store, { acp }, new UnexpectedClaude());
  const run = queued(store, 'acp');
  await runner.start(run, run.prompt);
  assert.equal(textOf(store, run), 'only');
  assert.equal(store.get('runs', run.id).status, 'interrupted');
});
test('unsupported Claude-specific operations fail before starting the engine', async (t) => {
  const { store } = fixture(t);
  const { runner } = openRunner(
    t,
    store,
    { codex: async () => assert.fail('must not open') },
    new UnexpectedClaude(),
  );
  for (const changes of [
    { purpose: 'compact' },
    { executor: 'native-v1' },
    { approvalMode: 'automatic' },
    { sideChat: { mode: 'discussion', routeKey: 'x' } },
  ] as const) {
    const run = queued(store, 'codex', changes);
    await assert.rejects(runner.start(run, run.prompt), { code: 'ENGINE_UNSUPPORTED' });
  }
});

test('steering rechecks queue ownership after validation and rejects a receipt after stop', async (t) => {
  const { store } = fixture(t);
  const run = queued(store, 'acp');
  const events: string[] = [];
  let announce = () => {};
  const ready = new Promise<void>((resolve) => {
    announce = resolve;
  });
  const factory = playback(async function* (route, signal) {
    yield { ...route, seq: 1, payload: { type: 'started' } };
    announce();
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true }),
    );
    yield { ...route, seq: 2, payload: { type: 'finished', status: 'stopped' } };
  });
  const { runner } = openRunner(t, store, {
    acp: async (context) => ({
      ...(await factory(context)),
      capabilities: { ...capabilities, steer: true },
      async steer(input) {
        events.push(input.text);
        if (input.text === 'late') runner.stop(run.id);
      },
    }),
  });
  const started = runner.start(run, run.prompt);
  await ready;
  const insert = (text: string, canDispatch?: () => boolean) =>
    runner.insert(run.id, {
      id: randomUUID(),
      text,
      canDispatch,
      dispatched: () => events.push('sent'),
      confirmed: () => events.push('confirmed'),
      released: () => events.push('released'),
    });
  let checks = 0;
  await assert.rejects(async () => insert('revoked', () => ++checks === 1));
  await insert('accepted', () => runner.canInsertNow(run.id) === true);
  await assert.rejects(async () => insert('late'));
  await started;
  assert.deepEqual(events, [
    'released',
    'sent',
    'accepted',
    'confirmed',
    'sent',
    'late',
    'released',
  ]);
  assert.deepEqual(
    store.list('messages').map((m) => m.text),
    ['accepted'],
  );
});
test('an unrecognized native request is denied without a manual or automatic grant', async (t) => {
  const { store, root } = fixture(t);
  const { runner } = openRunner(t, store, { codex: protocol(root) }, new UnexpectedClaude());
  const run = queued(store, 'codex', { mode: 'readonly' });
  await runner.start(run, run.prompt);
  assert.equal(textOf(store, run), 'gpt-fixture\n\ndecline');
  assert.equal(store.list('permissions').length, 0);
  assert.equal(store.repos.tools.listByRun(run.id)[0]?.status, 'denied');
});

test('a periodic trace failure interrupts the run and releases the driver', async (t) => {
  const { store } = fixture(t);
  const run = queued(store, 'acp');
  let closed = false;
  const acp = playback(async function* (route, signal) {
    yield { ...route, seq: 1, payload: { type: 'started' } };
    yield { ...route, seq: 2, payload: { type: 'message.delta', text: 'pending', itemId: 'i' } };
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 2000);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timeout);
          resolve();
        },
        { once: true },
      );
    });
  });
  const { runner } = openRunner(t, store, {
    acp: async (context) => ({
      ...(await acp(context)),
      async close() {
        closed = true;
      },
    }),
  });
  store.events.on('event', (event: { type: string }) => {
    if (event.type === 'message.delta') throw new Error('trace_failure');
  });
  await runner.start(run, run.prompt);
  assert.equal(store.get('runs', run.id).status, 'interrupted');
  assert.equal(closed, true);
});

test('native previews remain scoped, redacted and unique through duplicate and interrupted frames', async (t) => {
  const { store, dir } = fixture(t);
  const codex = playback(async function* (route) {
    let seq = 0;
    const frame = (payload: EngineEvent['payload']) => ({ ...route, seq: ++seq, payload });
    yield frame({ type: 'started' });
    const start = {
      type: 'operation.started',
      itemId: 'shell',
      name: 'commandExecution',
      summary: 'echo --token fixture_cli\n' + '"'.repeat(3000),
    } as const;
    yield frame(start);
    yield frame(start);
    const finish = {
      type: 'operation.finished',
      itemId: 'shell',
      status: 'succeeded',
      output:
        'ok\n+{"refresh_token":"fixture_json","session_token":"fixture_sid"}\nCookie: sid=fixture_cookie\n--password fixture_pass\nAuthorization: Bearer abcdefghijklmnopqrstuvwxyz123456789\n' +
        'a'.repeat(33000) +
        'end',
    } as const;
    yield { ...frame(finish), turnId: 'foreign' };
    yield frame(finish);
    yield frame({ ...finish, output: 'overwritten' });
    yield frame({ ...start, itemId: 'pending', summary: 'wait' });
    yield frame({ type: 'finished', status: 'interrupted' });
  });
  const { runner } = openRunner(t, store, { codex }, new UnexpectedClaude());
  const run = queued(store, 'codex');
  await runner.start(run, run.prompt);
  const reader = new Store(dir);
  try {
    const tools = reader.repos.tools.listByRun(run.id);
    assert.equal(tools.length, 2);
    const completed = tools.find((tool) => tool.status === 'succeeded');
    assert.ok(completed);
    assert.match(completed.output, /^ok/);
    assert.equal(completed.outputTruncated, true);
    const saved = await new FileRecords(reader).toolOutput(completed.id);
    assert.match(saved, /end$/);
    assert.doesNotMatch(saved + completed.inputSummary, /fixture_/);
    assert.doesNotMatch(saved, /abcdefghijklmnopqrstuvwxyz/);
    assert.doesNotMatch(completed.output, /abcdefghijklmnopqrstuvwxyz/);
    assert.equal(JSON.parse(completed.inputSummary).native, 'codex');
    assert.ok(tools.every((tool) => tool.endedAt && tool.sessionId === run.sessionId));
  } finally {
    reader.close();
  }
});

test(
  'native child controls bind a local cycle, never stop the parent, and preserve terminal history',
  { timeout: 15000 },
  async (t) => {
    const { store, dir } = fixture(t);
    const ready = latch();
    const resume = latch();
    const calls: string[] = [];
    const play = playback(async function* (route) {
      let seq = 0;
      function frame(payload: EngineEvent['payload']) {
        return { ...route, seq: ++seq, payload };
      }
      yield frame({ type: 'started' });
      const child = {
        type: 'subagent.state',
        threadId: 'private-child',
        itemId: 'a',
        action: 'spawnAgent',
        status: 'running',
      } as const;
      yield { ...frame(child), sessionId: 'other' };
      yield frame({ ...child, status: 'pendingInit' });
      yield frame(child);
      yield frame(child);
      yield frame({ ...child, itemId: 'watch', action: 'wait', message: 'progress' });
      ready.resolve();
      await resume.promise;
      yield frame({ ...child, itemId: 'late', status: 'completed' });
      yield frame({ ...child, itemId: 'new', action: 'resumeAgent' });
      yield frame({ ...child, status: 'errored', message: 'late owner' });
      yield frame({
        ...child,
        itemId: 'new',
        action: 'resumeAgent',
        status: 'completed',
        message: 'final',
      });
      yield frame({
        ...child,
        itemId: 'new',
        action: 'resumeAgent',
        status: 'completed',
        message: 'duplicate final',
      });
      yield frame({ ...child, itemId: 'orphan', threadId: 'another' });
      yield frame({ type: 'finished', status: 'completed' });
    });
    const codex: EngineFactory = async (ctx) => ({
      ...(await play(ctx)),
      async stopChild(thread, itemId) {
        assert.equal(itemId, 'a');
        calls.push(thread);
        if (calls.length === 1) throw new Error('unconfirmed');
      },
    });
    const { runner } = openRunner(t, store, { codex }, new UnexpectedClaude());
    const run = queued(store, 'codex');
    const pending = runner.start(run, run.prompt);
    await ready.promise;
    try {
      const rows = () => store.sessionSnapshots.read(run.sessionId).subagents;
      assert.equal(rows().length, 1);
      const first = rows()[0];
      assert.ok(first);
      assert.equal(first.summary, 'progress');
      assert.equal(
        store.runHistory(run.id).events.filter((e) => e.type === 'subagent.progress').length,
        2,
      );
      await assert.rejects(runner.stopSubagent(run.id, 'private-child'));
      await assert.rejects(runner.stopSubagent(run.id, first.id));
      assert.equal(rows()[0]?.status, 'running');
      await runner.stopSubagent(run.id, first.id);
      assert.deepEqual(calls, ['private-child', 'private-child']);
      assert.equal(rows()[0]?.status, 'stopped');
      assert.equal(store.get('runs', run.id).status, 'running');
    } finally {
      resume.resolve();
      await pending;
    }
    const reader = new Store(dir);
    try {
      const rows = reader.sessionSnapshots.read(run.sessionId).subagents;
      assert.deepEqual(rows.map((s) => s.status).sort(), ['completed', 'interrupted', 'stopped']);
      assert.equal(rows.find((s) => s.status === 'completed')?.summary, 'final');
      assert.doesNotMatch(JSON.stringify(rows), /private-child/);
      assert.equal(reader.get('runs', run.id).status, 'completed');
    } finally {
      reader.close();
    }
  },
);

function latch() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test(
  'a native child completing while stop is in flight cannot be reported as stopped',
  { timeout: 10000 },
  async (t) => {
    const { store } = fixture(t);
    const ready = latch(),
      entered = latch(),
      completed = latch(),
      end = latch();
    const play = playback(async function* (route) {
      yield { ...route, seq: 1, payload: { type: 'started' } };
      const child = {
        type: 'subagent.state',
        threadId: 'child',
        itemId: 'start',
        action: 'spawnAgent',
        status: 'running',
      } as const;
      yield { ...route, seq: 2, payload: child };
      ready.resolve();
      await entered.promise;
      yield { ...route, seq: 3, payload: { ...child, status: 'completed' } };
      completed.resolve();
      await end.promise;
      yield { ...route, seq: 4, payload: { type: 'finished', status: 'completed' } };
    });
    const codex: EngineFactory = async (ctx) => ({
      ...(await play(ctx)),
      async stopChild() {
        entered.resolve();
        await completed.promise;
      },
    });
    const { runner } = openRunner(t, store, { codex }, new UnexpectedClaude());
    const run = queued(store, 'codex');
    const pending = runner.start(run, run.prompt);
    await ready.promise;
    try {
      const get = () => store.sessionSnapshots.read(run.sessionId).subagents[0];
      const first = get();
      assert.ok(first);
      await assert.rejects(runner.stopSubagent(run.id, first.id), {
        code: 'SUBAGENT_STOP_UNAVAILABLE',
      });
      assert.equal(get()?.status, 'completed');
    } finally {
      entered.resolve();
      end.resolve();
      await pending;
    }
  },
);
