/**
 * @file 验证外置 Gemini MCP 的授权、回执、幂等和并发边界。
 * @implementation 使用固定作业替身覆盖审批、指定作业续问、权限撤回和提交不明。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { EnabledMcp } from '../../server/infra/skills/extensions.js';
import { createGeminiExternal } from '../../server/modules/runs/mcp-tools/gemini-external.js';
import type { CheckedMcpHost } from '../../server/modules/runs/mcp-tools/checked-mcp.js';
import type { RunMcpToolHost } from '../../server/modules/runs/mcp-tools/types.js';
import { AppError } from '../../shared/errors.js';

const firstJob = '20270101-210000-abcdef';
const secondJob = '20270101-210001-abcdef';
const sessionUrl = 'https://gemini.google.com/u/1/app/thread-1234';

const jobResult = (status: string, jobId = firstJob, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ status, job_id: jobId, mode_requested: 'task', ...extra });
const completedJob = (jobId = firstJob) =>
  jobResult('done', jobId, {
    mode_verified: 'task',
    conversation_url: sessionUrl,
    response_markdown: 'Only the requested reply',
    artifact_dir: '/private/external-job',
  });

function fixture() {
  const projectId = randomUUID();
  const sessionId = randomUUID();
  const revision = randomUUID();
  const abort = new AbortController();
  const server: EnabledMcp = {
    id: randomUUID(),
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
      { name: 'gemini_send', description: 'Fixture Send' },
      { name: 'gemini_result', description: 'Fixture result' },
    ],
  };
  let current: EnabledMcp | undefined = server;
  let approvalEffect: () => void | Promise<void> = () => {};
  let resultEffect: (name: string, args: Record<string, unknown>) => string | Promise<string> = (
    name,
  ) => (name === 'gemini_send' ? jobResult('pending') : completedJob());
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const approvals: string[] = [];
  const host = {
    projectId,
    workingDirectory: '/fixture',
    run: { projectId, sessionId, browserRevision: revision, mode: 'edit' },
    mcp: [server],
    getExtension: () => {
      if (!current) throw new AppError('NOT_FOUND', 'Fixture service removed', 404);
      return current;
    },
    verifyCurrent: () => {},
    verifyDispatch: async () => {},
    toolSignal: () => abort.signal,
    approve: async (operation) => {
      approvals.push(operation.toolCallId);
      await approvalEffect();
    },
    dispatchMcp: async (_server, _cwd, name, args, signal, beforeCall) => {
      await beforeCall?.();
      signal.throwIfAborted();
      calls.push({ name, args });
      return resultEffect(name, args);
    },
    event: () => {},
  } satisfies Pick<
    RunMcpToolHost & CheckedMcpHost,
    | 'projectId'
    | 'workingDirectory'
    | 'mcp'
    | 'getExtension'
    | 'verifyCurrent'
    | 'verifyDispatch'
    | 'toolSignal'
    | 'approve'
    | 'dispatchMcp'
    | 'event'
  > & { run: Pick<RunMcpToolHost['run'], 'projectId' | 'sessionId' | 'browserRevision' | 'mode'> };
  const make = (overrides: Partial<RunMcpToolHost & CheckedMcpHost> = {}) =>
    createGeminiExternal({ ...host, ...overrides } as RunMcpToolHost & CheckedMcpHost);
  const adapter = make();
  assert.ok(adapter);
  const start = {
    projectId,
    requestId: randomUUID(),
    promptText: 'Fixture prompt',
    branchName: 'fixture',
  };
  return {
    host,
    server,
    projectId,
    start,
    calls,
    approvals,
    make,
    adapter,
    abort,
    change: (next?: EnabledMcp) => {
      current = next;
    },
    onApproval: (effect: typeof approvalEffect) => {
      approvalEffect = effect;
    },
    onResult: (effect: typeof resultEffect) => {
      resultEffect = effect;
    },
  };
}

test('Gemini external sends with approval and queries only the recorded job, then follows up in its original thread', async () => {
  const f = fixture();
  const first = await f.adapter.start(f.start, 'start');
  assert.equal(first.status, 'waiting');
  const sent = f.calls[0]?.args;
  assert.equal(sent?.mode, 'task');
  assert.equal(sent?.raw_prompt, true);
  assert.equal(sent?.wait_seconds, 0);
  assert.equal(sent?.reuse_current, false);
  assert.equal(sent?.force, false);
  assert.equal(sent?.continue_last, false);
  assert.equal('continue_job_id' in (sent ?? {}), false);

  const action = { projectId: f.projectId, turnId: first.turnId };
  const complete = await f.adapter.status(action, 80, 'status');
  assert.equal(complete.status, 'completed');
  assert.equal(complete.sessionUrl, sessionUrl);
  assert.equal(complete.replyText, 'Only the requested reply');
  assert.equal('artifact_dir' in complete, false);
  assert.deepEqual(f.calls[1], {
    name: 'gemini_result',
    args: { job_id: firstJob, wait_seconds: 20 },
  });

  f.onResult((name) =>
    name === 'gemini_send'
      ? jobResult('pending', secondJob, { conversation_url: sessionUrl })
      : completedJob(secondJob),
  );
  const follow = { ...action, requestId: randomUUID(), promptText: 'Follow up' };
  const next = await f.adapter.followUp(follow, 'follow-up');
  assert.equal(next.turnCount, 2);
  assert.equal(f.calls[2]?.args.continue_job_id, firstJob);
  assert.equal('conversation_url' in (f.calls[2]?.args ?? {}), false);
  assert.equal((await f.adapter.followUp(follow, 'duplicate')).turnId, next.turnId);
  await assert.rejects(f.adapter.followUp({ ...follow, requestId: randomUUID() }, 'other'), {
    code: 'CLOUD_TURN_NOT_READY',
  });
  assert.equal((await f.adapter.status({ ...action, turnId: next.turnId }, 0)).status, 'completed');
  assert.deepEqual(f.approvals, ['start', 'follow-up']);
});

test('Gemini external declines wrong, shared, ambiguous, and unselected service grants', () => {
  const f = fixture();
  assert.equal(f.make({ mcp: [] }), undefined);
  assert.equal(f.make({ mcp: [{ ...f.server, name: 'other' }] }), undefined);
  assert.equal(f.make({ mcp: [{ ...f.server, projectId: randomUUID() }] }), undefined);
  assert.equal(f.make({ mcp: [{ ...f.server, shareAcrossProjects: true }] }), undefined);
  assert.equal(f.make({ mcp: [f.server, { ...f.server, id: randomUUID() }] }), undefined);
  assert.equal(
    f.make({ mcp: [{ ...f.server, allowedTools: [{ name: 'gemini_send', access: 'read' }] }] }),
    undefined,
  );
});

test('Gemini external blocks revoked grants before dispatch and blocks previously completed output', async () => {
  const f = fixture();
  f.onApproval(() => f.change({ ...f.server, version: 2 }));
  assert.equal((await f.adapter.start(f.start, 'start')).status, 'failed');
  assert.deepEqual(f.calls, []);
  assert.equal(f.make(), undefined);

  const g = fixture();
  g.onResult(() => completedJob());
  const done = await g.adapter.start(g.start, 'start');
  assert.equal(done.status, 'completed');
  g.change();
  assert.throws(() => g.adapter.verify({ projectId: g.projectId, turnId: done.turnId }), {
    code: 'MCP_TOOL_NOT_ALLOWED',
  });
  await assert.rejects(g.adapter.status({ projectId: g.projectId, turnId: done.turnId }, 0), {
    code: 'MCP_TOOL_NOT_ALLOWED',
  });
  assert.equal(g.calls.length, 1);
});

test('Gemini external isolates turn IDs by project, Agent session and browser revision', async () => {
  const f = fixture();
  const first = await f.adapter.start(f.start, 'start');
  const query = { projectId: f.projectId, turnId: first.turnId };
  const otherSession = f.make({
    run: { ...f.host.run, sessionId: randomUUID() } as RunMcpToolHost['run'],
  });
  const newRevision = f.make({
    run: { ...f.host.run, browserRevision: randomUUID() } as RunMcpToolHost['run'],
  });
  assert.ok(otherSession && newRevision);
  for (const foreign of [otherSession, newRevision]) {
    await assert.rejects(foreign.status(query, 0), { code: 'CLOUD_TURN_NOT_FOUND' });
  }
  await assert.rejects(f.adapter.status({ ...query, projectId: randomUUID() }, 0), {
    code: 'CLOUD_TURN_NOT_FOUND',
  });
  assert.equal(f.calls.length, 1);
});

test('Gemini external never replays a send after a transport loss or from concurrent requests', async () => {
  const f = fixture();
  let enterApproval = () => {};
  const approvalStarted = new Promise<void>((resolve) => {
    enterApproval = resolve;
  });
  let releaseApproval = () => {};
  const approval = new Promise<void>((resolve) => {
    releaseApproval = resolve;
  });
  f.onApproval(() => {
    enterApproval();
    return approval;
  });
  f.onResult(() => {
    throw new AppError('MCP_TIMEOUT', 'Fixture private transport details', 502);
  });
  const first = f.adapter.start(f.start, 'start');
  await approvalStarted;
  const duplicate = await f.adapter.start(f.start, 'duplicate');
  assert.equal(duplicate.status, 'submitting');
  releaseApproval();
  const uncertain = await first;
  assert.equal(uncertain.turnId, duplicate.turnId);
  assert.equal(uncertain.status, 'uncertain');
  const action = { projectId: f.projectId, turnId: uncertain.turnId };
  assert.equal((await f.adapter.status(action, 10)).status, 'uncertain');
  assert.equal((await f.adapter.start(f.start, 'duplicate-later')).status, 'uncertain');
  await assert.rejects(f.adapter.start({ ...f.start, promptText: 'Changed' }, 'id-conflict'), {
    code: 'CLOUD_REQUEST_CONFLICT',
  });
  await assert.rejects(
    f.adapter.followUp({ ...action, requestId: randomUUID(), promptText: 'Follow up' }, 'follow'),
    {
      code: 'CLOUD_TURN_NOT_READY',
    },
  );
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.approvals, ['start']);
});

test('Gemini external ignores unverified mode, wrong thread and reused job IDs', async () => {
  const f = fixture();
  f.onResult(() =>
    jobResult('done', firstJob, {
      mode_verified: 'chat',
      conversation_url: sessionUrl,
      response_markdown: 'Wrong mode',
    }),
  );
  const first = await f.adapter.start(f.start, 'start');
  assert.equal(first.status, 'uncertain');
  assert.equal(first.replyText, undefined);

  const g = fixture();
  g.onResult(() => completedJob());
  const done = await g.adapter.start(g.start, 'start');
  const action = { projectId: g.projectId, turnId: done.turnId };
  const reused = await g.adapter.followUp(
    { ...action, requestId: randomUUID(), promptText: 'Follow up' },
    'follow',
  );
  assert.equal(reused.status, 'uncertain');
  assert.equal(reused.replyText, undefined);
  assert.equal(g.calls.length, 2);

  const h = fixture();
  const pending = await h.adapter.start(h.start, 'start');
  h.onResult(() =>
    jobResult('done', secondJob, {
      mode_verified: 'task',
      conversation_url: sessionUrl,
      response_markdown: 'Wrong job',
    }),
  );
  const wrong = await h.adapter.status({ projectId: h.projectId, turnId: pending.turnId }, 0);
  assert.equal(wrong.message, 'external_job_changed');
  assert.equal(wrong.replyText, undefined);

  const j = fixture();
  j.onResult(() => completedJob());
  const prior = await j.adapter.start(j.start, 'start');
  j.onResult(() =>
    jobResult('done', secondJob, {
      mode_verified: 'task',
      conversation_url: 'https://gemini.google.com/u/1/app/other-thread',
      response_markdown: 'Different thread',
    }),
  );
  const changed = await j.adapter.followUp(
    {
      projectId: j.projectId,
      turnId: prior.turnId,
      requestId: randomUUID(),
      promptText: 'Continue',
    },
    'follow-up',
  );
  assert.equal(changed.message, 'external_thread_unverified');
  assert.equal(changed.replyText, undefined);
  await j.adapter.status({ projectId: j.projectId, turnId: changed.turnId }, 0);
  assert.equal(j.calls.length, 2);
});

test('Gemini external retries only reads after transient status failures and handles business failure safely', async () => {
  const f = fixture();
  const first = await f.adapter.start(f.start, 'start');
  const action = { projectId: f.projectId, turnId: first.turnId };
  f.onResult(() => {
    throw new AppError('MCP_TIMEOUT', 'Fixture private URL', 502);
  });
  const stalled = await f.adapter.status(action, 90);
  assert.equal(stalled.status, 'waiting');
  assert.equal(stalled.message, 'external_result_temporarily_unavailable');
  f.onResult(() => {
    const failed = jobResult('failed', firstJob, {
      error: { code: 'JOB_FAILED', message: 'private text' },
    });
    throw new AppError('MCP_TOOL_FAILED', `MCP failure\n${failed}`, 502);
  });
  const failed = await f.adapter.status(action, 0);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.message, 'external_job_failed');
  assert.equal(f.calls.filter(({ name }) => name === 'gemini_send').length, 1);
});
