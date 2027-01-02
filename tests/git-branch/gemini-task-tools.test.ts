/**
 * @file 验证主模型 Gemini 任务工具的审批、原线程追问与状态隔离。
 * @implementation 通过实际工具声明和浏览器替身测试并发请求、撤权取消与后续只读核对。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { Run } from '#shared/types.js';
import type { GeminiObservation } from '#shared/desktop/gemini-observation.js';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import { createCollector } from '#server/modules/runs/capabilities/catalog/declarations.js';
import type { CloudSessionBrowserDriver } from '#server/modules/cloud-sessions/index.js';
import type { CheckedMcpHost } from '#server/modules/runs/mcp-tools/checked-mcp.js';
import { createGeminiTaskRegistrar } from '#server/modules/runs/mcp-tools/gemini-task-tools.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';

const toolName = 'browser_gemini_task';
const home = 'https://gemini.google.com/app';
const thread = `${home}/test-thread`;

const resultSchema = z
  .object({
    turnId: z.string(),
    route: z.enum(['builtin', 'external']),
    status: z.string(),
    turnCount: z.number(),
    replyText: z.string().optional(),
    replyTruncated: z.boolean().optional(),
    message: z.string().optional(),
  })
  .strict();

function pageFixture() {
  const tabId = randomUUID();
  const input = {
    text: '',
    userCount: 0,
    url: home,
    lastUserText: '',
    opens: 0,
    clicks: 0,
    reads: 0,
  };
  const driver: CloudSessionBrowserDriver = {
    async invoke(call, signal) {
      signal?.throwIfAborted();
      if (call.name === 'browser_open_tab') {
        input.opens += 1;
        return { text: `tabId: ${tabId}\n已打开 ${home}` };
      }
      assert.equal(call.tabId, tabId);
      if (call.name === 'browser_snapshot') {
        input.reads += 1;
        assert.equal(call.args.geminiTask, true);
        const observation: GeminiObservation = {
          url: input.url,
          mode: 'task',
          blocked: 'none',
          inputReady: true,
          inputText: input.text,
          generating: false,
          inputRef: 'r1-1',
          sendRef: input.text ? 'r1-2' : undefined,
          userCount: input.userCount,
          lastUserText: input.lastUserText,
          replyCount: input.userCount,
          lastReplyText: input.userCount ? `Result ${input.userCount}` : '',
        };
        return { text: JSON.stringify(observation) };
      }
      if (call.name === 'browser_type') {
        input.text = String(call.args.text);
        return {};
      }
      if (call.name === 'browser_click') {
        input.clicks += 1;
        input.userCount += 1;
        input.lastUserText = input.text;
        input.text = '';
        input.url = thread;
        return {};
      }
      throw new Error(`Unexpected browser operation ${call.name}`);
    },
  };
  return { input, driver };
}

function makeHost(
  options: {
    projectId?: string;
    sessionId?: string;
    browserRevision?: string;
    mode?: Run['mode'];
    approve?: RunMcpToolHost['approve'];
    mcp?: RunMcpToolHost['mcp'];
    getExtension?: RunMcpToolHost['getExtension'];
    dispatchMcp?: CheckedMcpHost['dispatchMcp'];
  } = {},
) {
  const projectId = options.projectId ?? randomUUID();
  const signal = new AbortController();
  const grant = new AbortController();
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const approvals: Parameters<RunMcpToolHost['approve']>[0][] = [];
  const run = {
    id: randomUUID(),
    projectId,
    sessionId: options.sessionId ?? randomUUID(),
    browserRevision: options.browserRevision ?? randomUUID(),
    mode: options.mode ?? 'edit',
  } as Run;
  const unused = () => {
    throw new Error('Unexpected fixture call');
  };
  const host: RunMcpToolHost & CheckedMcpHost = {
    projectId,
    run,
    workingDirectory: '/fixture',
    native: true,
    automaticApproval: false,
    signal: signal.signal,
    toolSignal: () => toolContext.getStore() ?? signal.signal,
    branchSignal: () => undefined,
    toolContext,
    toolWork: new Map(),
    sendInsertion: unused,
    claimTool: unused,
    finishTool: unused,
    cleanError: String,
    pagedOutputIds: new Set(),
    updatePlan: unused,
    requestClarification: unused,
    getTool: unused,
    getExtension: options.getExtension ?? unused,
    event: () => undefined,
    writeProject: unused,
    artifacts: { publish: unused, publishScreenshot: unused, toolOutput: unused },
    mcp: options.mcp ?? [],
    dispatchMcp: options.dispatchMcp ?? unused,
    skillBindings: [],
    readSkillBindings: () => [],
    weatherEnabled: false,
    packages: new Map(),
    storage: '/fixture',
    executePackage: unused,
    allowed: () => true,
    verifyCurrent: () => signal.signal.throwIfAborted(),
    verifyDispatch: async () => signal.signal.throwIfAborted(),
    browserAccess: {
      signal: () => grant.signal,
      verify: () => grant.signal.throwIfAborted(),
    },
    approve: async (...args: Parameters<RunMcpToolHost['approve']>) => {
      approvals.push(args[0]);
      return options.approve?.(...args);
    },
  };
  return { host, approvals, signal, grant };
}

function collect(
  register: ReturnType<typeof createGeminiTaskRegistrar>,
  host: RunMcpToolHost & CheckedMcpHost,
) {
  const collector = createCollector();
  register(host, collector.registration('atelier.browser'));
  const tool = collector.selected().find(({ name }) => name === toolName);
  return (
    tool &&
    (async (args: Record<string, unknown>) => {
      const output = await tool.handler(args, randomUUID());
      const projected = JSON.parse(JSON.stringify(output));
      return resultSchema.parse(projected);
    })
  );
}

const startInput = {
  action: 'start',
  requestId: 'start-1',
  promptText: 'May I see the result?',
  waitSeconds: 0,
};

function externalService(projectId: string, serverId = randomUUID()): EnabledMcp {
  return {
    id: serverId,
    projectId,
    name: 'gemini-web-fixed',
    description: '',
    version: 1,
    enabled: true,
    source: 'atelier',
    kind: 'mcp',
    status: 'connected',
    transport: { type: 'stdio', command: 'fixture', args: [], envNames: [] },
    allowedTools: [
      { name: 'gemini_send', access: 'approval' },
      { name: 'gemini_result', access: 'read' },
    ],
    tools: [
      { name: 'gemini_send', description: 'send' },
      { name: 'gemini_result', description: 'result' },
    ],
  };
}

function remoteFixture(projectId: string) {
  const service = externalService(projectId);
  const sends: Record<string, unknown>[] = [];
  const reads: Record<string, unknown>[] = [];
  const jobIds = ['20270101-210001-abcdef', '20270101-210002-abcdef'];
  const dispatchMcp: CheckedMcpHost['dispatchMcp'] = async (
    _server,
    _cwd,
    name,
    args,
    signal,
    beforeDispatch,
  ) => {
    await beforeDispatch?.();
    signal.throwIfAborted();
    if (name === 'gemini_send') {
      const jobId = jobIds[sends.length];
      assert.ok(jobId);
      sends.push(args);
      return JSON.stringify({ job_id: jobId, status: 'pending', mode_requested: 'task' });
    }
    assert.equal(name, 'gemini_result');
    reads.push(args);
    const jobId = String(args.job_id);
    const index = jobIds.indexOf(jobId);
    assert.ok(index >= 0);
    return JSON.stringify({
      job_id: jobId,
      status: 'done',
      mode_requested: 'task',
      mode_verified: 'task',
      conversation_url: thread,
      response_markdown: `Result ${index + 1}`,
    });
  };
  return { service, sends, reads, dispatchMcp };
}

for (const route of ['builtin', 'external'] as const) {
  test(`${route} contract checks approval, idempotency, status and original thread follow-up`, async () => {
    const fixture = pageFixture();
    const projectId = randomUUID();
    const remote = remoteFixture(projectId);
    const register = createGeminiTaskRegistrar(() => fixture.driver);
    const { host, approvals } = makeHost({
      projectId,
      ...(route === 'external'
        ? {
            mcp: [remote.service],
            getExtension: () => remote.service,
            dispatchMcp: remote.dispatchMcp,
          }
        : {}),
    });
    const tool = collect(register, host);
    assert.ok(tool);
    const input = { ...startInput, ...(route === 'external' ? { route } : {}) };
    const [first, duplicate] = await Promise.all([tool(input), tool(input)]);
    assert.equal(duplicate.turnId, first.turnId);
    assert.equal(first.route, route);
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0]?.kind, route === 'builtin' ? 'browser' : 'mcp');
    assert.match(approvals[0]?.command ?? '', /May I see the result/);
    const checked = await tool({ action: 'status', turnId: first.turnId, waitSeconds: 4 });
    assert.equal(checked.status, 'completed');
    assert.equal(checked.replyText, 'Result 1');
    assert.equal(approvals.length, 1);
    await assert.rejects(tool({ ...input, promptText: 'A different message' }), {
      code: 'GEMINI_REQUEST_CONFLICT',
    });
    await assert.rejects(
      tool({
        action: 'follow_up',
        turnId: first.turnId,
        route: route === 'builtin' ? 'external' : 'builtin',
        promptText: 'Second',
        requestId: 'follow',
      }),
      { code: 'GEMINI_ROUTE_CHANGED' },
    );
    const second = await tool({
      action: 'follow_up',
      turnId: first.turnId,
      promptText: 'Second',
      requestId: 'follow',
      waitSeconds: 4,
    });
    assert.equal(second.turnCount, 2);
    assert.equal(second.replyText, 'Result 2');
    assert.equal(approvals.length, 2);
    if (route === 'builtin') {
      assert.equal(fixture.input.clicks, 2);
      assert.equal(fixture.input.opens, 1);
      assert.equal(remote.sends.length, 0);
    } else {
      assert.equal(fixture.input.opens, 0);
      assert.equal(remote.sends.length, 2);
      assert.equal(remote.sends[1]?.continue_job_id, '20270101-210001-abcdef');
      assert.ok(remote.reads.some(({ job_id }) => job_id === '20270101-210002-abcdef'));

      const replacement = externalService(projectId);
      const next = makeHost({
        projectId,
        sessionId: host.run.sessionId,
        browserRevision: host.run.browserRevision,
        mcp: [replacement],
        getExtension: () => replacement,
        dispatchMcp: remote.dispatchMcp,
      });
      const secondHost = collect(register, next.host);
      assert.ok(secondHost);
      await assert.rejects(secondHost(input), { code: 'CLOUD_TURN_NOT_FOUND' });
      await assert.rejects(secondHost({ action: 'status', turnId: first.turnId, waitSeconds: 0 }), {
        code: 'CLOUD_TURN_NOT_FOUND',
      });
      assert.equal(next.approvals.length, 0);
      assert.equal(remote.sends.length, 2);
    }
  });
}

test('project, session and browser grant revision isolate model turn handles', async () => {
  const fixture = pageFixture();
  const register = createGeminiTaskRegistrar(
    () => fixture.driver,
    () => undefined,
  );
  const { host, signal } = makeHost();
  const tool = collect(register, host);
  assert.ok(tool);
  const started = await tool(startInput);
  const { projectId, sessionId, browserRevision } = host.run;
  assert.ok(projectId);
  for (const options of [
    { sessionId, browserRevision },
    { projectId, browserRevision },
    { projectId, sessionId },
  ]) {
    const unseen = collect(register, makeHost(options).host);
    assert.ok(unseen);
    await assert.rejects(unseen({ action: 'status', turnId: started.turnId, waitSeconds: 0 }), {
      code: 'CLOUD_TURN_NOT_FOUND',
    });
  }
  const revisionChanged = collect(register, makeHost({ projectId, sessionId }).host);
  assert.ok(revisionChanged);
  await assert.rejects(revisionChanged(startInput), { code: 'BROWSER_ACCESS_DENIED' });
  signal.abort();
  assert.equal(collect(register, makeHost({ mode: 'readonly' }).host), undefined);
});

test('denying approval or removing the grant during approval performs no desktop action', async () => {
  const fixture = pageFixture();
  const register = createGeminiTaskRegistrar(
    () => fixture.driver,
    () => undefined,
  );
  const denied = makeHost({
    approve: async () => {
      throw new AppError('DENIED', 'Permission denied', 403);
    },
  });
  const denyTool = collect(register, denied.host);
  assert.ok(denyTool);
  await assert.rejects(denyTool(startInput), { code: 'DENIED' });
  await assert.rejects(denyTool(startInput), { code: 'DENIED' });
  assert.equal(denied.approvals.length, 1);
  let passApproval: () => void = () => undefined;
  let entered: () => void = () => undefined;
  const waiting = new Promise<void>((resolve) => {
    passApproval = resolve;
  });
  const approvalStarted = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const revoked = makeHost({
    approve: async () => {
      entered();
      await waiting;
    },
  });
  const revokeTool = collect(register, revoked.host);
  assert.ok(revokeTool);
  const attempted = revokeTool(startInput);
  await approvalStarted;
  revoked.grant.abort(new AppError('BROWSER_DENIED', 'Browser grant revoked', 403));
  passApproval();
  await assert.rejects(attempted, { code: 'BROWSER_DENIED' });
  assert.equal(fixture.input.opens, 0);
  assert.equal(fixture.input.clicks, 0);
});

test('canceling stops sampling and a new authorized status only rechecks the original reply', async () => {
  const fixture = pageFixture();
  const register = createGeminiTaskRegistrar(
    () => fixture.driver,
    () => undefined,
  );
  const { host, signal } = makeHost();
  const tool = collect(register, host);
  assert.ok(tool);
  const sent = await tool(startInput);
  const deadline = Date.now() + 2_000;
  while ((fixture.input.clicks === 0 || fixture.input.reads < 4) && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(fixture.input.clicks, 1);
  signal.abort();
  const samplesAfterStop = fixture.input.reads;
  await new Promise<void>((resolve) => setTimeout(resolve, 20));
  assert.equal(fixture.input.reads, samplesAfterStop);

  const { projectId, sessionId, browserRevision } = host.run;
  assert.ok(projectId);
  const next = makeHost({ projectId, sessionId, browserRevision });
  const statusTool = collect(register, next.host);
  assert.ok(statusTool);
  const result = await statusTool({ action: 'status', turnId: sent.turnId, waitSeconds: 4 });
  assert.equal(result.status, 'completed');
  assert.equal(result.replyText, 'Result 1');
  assert.equal(fixture.input.clicks, 1);
  assert.equal(next.approvals.length, 0);
});
