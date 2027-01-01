/**
 * @file 验证团队 MCP 注册、主工具票据、审批和回执。
 * @implementation 使用实际 SDK 工具定义及宿主替身证明调用主体与受控权限不会被模型参数替换。
 * @updated 2027-01-02T14:00:00+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { test } from 'node:test';
import { buildRunMcpTools, type RunMcpToolHost } from '#server/modules/runs/mcp-tools/index.js';
import type { TeamToolHost } from '#server/modules/runs/mcp-tools/team-types.js';
import type { TeamTask } from '#server/modules/runs/team/scheduler-types.js';
import type { RequestedOperation } from '#server/infra/agent/permissions.js';
import { AppError, now, type Run, type ToolCall } from '#shared/types.js';

const spawn = { id: 'reader', name: 'Reader', prompt: 'Read notes', readOnly: true };

function fixture(mode: Run['mode'] = 'edit') {
  const calls: unknown[] = [];
  const permissions: RequestedOperation[] = [];
  const signal = new AbortController().signal;
  const scope = new AsyncLocalStorage<AbortSignal>();
  let decision = 'allowed';
  let subagentId: string | undefined;
  let name = '';
  const unsupported = () => assert.fail('Unexpected host operation');
  const task: TeamTask = {
    ...spawn,
    turn: 2,
    attempt: 1,
    status: 'completed',
    createdAt: now(),
    nativeThreadId: 'sdk-private-session-id',
    result: 'Result from sdk-private-session-id',
    messages: [{ id: 'msg', text: 'private follow-up text', turn: 2, status: 'acknowledged' }],
  };
  const team: TeamToolHost = {
    spawn: async (input, roleSlug) => {
      calls.push({ input, roleSlug });
      return task;
    },
    list: () => [task],
    wait: async (ids, waitSignal) => {
      assert.deepEqual(ids, [spawn.id]);
      assert.equal(waitSignal?.aborted, false);
      return [task];
    },
    send: (id, message) => {
      calls.push({ id, message });
      return task;
    },
    stop: unsupported,
    resume: unsupported,
    closeAgent: unsupported,
    mutateRole: async (input, approve) => {
      calls.push(input);
      if (input.action === 'create') {
        if (
          !(await approve({
            projectId: 'project',
            action: 'create',
            name: input.name,
            version: 'frozen',
            tools: input.tools,
            enable: input.enable,
            after: 'instruction diff',
          }))
        )
          throw new AppError('PERMISSION_DENIED', 'Role change denied.', 403);
      }
      return { complete: true, roles: [] };
    },
  };
  const run: Run = {
    id: 'run',
    sessionId: 'session',
    projectId: 'project',
    prompt: '',
    status: 'running',
    mode,
    startedAt: null,
    endedAt: null,
    createdAt: now(),
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'http://127.0.0.1:1', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
  const host: RunMcpToolHost = {
    team,
    run,
    projectId: run.projectId,
    workingDirectory: '/project',
    native: false,
    automaticApproval: false,
    allowed: (capability) => capability === 'read' || capability === 'write',
    verifyCurrent: () => signal.throwIfAborted(),
    verifyDispatch: async () => signal.throwIfAborted(),
    signal,
    toolSignal: () => scope.getStore() ?? signal,
    branchSignal: () => signal,
    toolContext: scope,
    toolWork: new Map(),
    sendInsertion() {},
    claimTool(ticket, fullName) {
      if (ticket !== 'authorized') return undefined;
      name = fullName;
      return { id: 'call', subagentId };
    },
    getTool: (id): ToolCall => ({
      id,
      name,
      runId: run.id,
      sessionId: run.sessionId,
      subagentId,
      inputSummary: '',
      output: '',
      status: 'running',
      startedAt: now(),
      endedAt: null,
    }),
    finishTool: () => undefined,
    cleanError: (error) => (error instanceof Error ? error.message : 'Error'),
    pagedOutputIds: new Set(),
    updatePlan: unsupported,
    requestClarification: unsupported,
    getExtension: unsupported,
    event() {},
    approve: async (request) => {
      permissions.push(request);
      return { status: decision };
    },
    writeProject: unsupported,
    artifacts: { publish: unsupported, publishScreenshot: unsupported, toolOutput: unsupported },
    mcp: [],
    skillBindings: [],
    readSkillBindings: unsupported,
    weatherEnabled: false,
    packages: new Map(),
    storage: '/database',
    executePackage: unsupported,
  };
  const tools = buildRunMcpTools(host);
  async function invoke(name: string, input: Record<string, unknown>, ticket = 'authorized') {
    const tool = tools.mcpTools.find((entry) => entry.name === name);
    assert.ok(tool);
    const fullName = `mcp__atelier__${name}`;
    const parse = tools.mcpInputs.get(fullName);
    assert.ok(parse);
    parse(input);
    return tool.handler({ ...input, atelierTicket: ticket }, {});
  }
  return {
    host,
    calls,
    permissions,
    invoke,
    nested() {
      subagentId = 'child';
    },
    deny() {
      decision = 'denied';
    },
  };
}

test('team tool requests require a parent ticket and receipts preserve message status without private thread identity', async () => {
  const f = fixture();
  assert.equal((await f.invoke('spawn_agent', spawn, 'fake')).isError, true);
  assert.equal(f.calls.length, 0);
  const started = await f.invoke('spawn_agent', {
    ...spawn,
    roleSlug: 'repo-reader',
    model: 'fixture',
  });
  assert.notEqual(started.isError, true);
  assert.deepEqual(f.calls, [{ input: { ...spawn, model: 'fixture' }, roleSlug: 'repo-reader' }]);
  const settled = JSON.stringify(await f.invoke('wait_agent', { ids: [spawn.id] }));
  assert.match(settled, /acknowledged/);
  assert.match(settled, /Result/);
  assert.doesNotMatch(settled, /sdk-private-session-id|private follow-up text|Read notes/);
  f.nested();
  assert.equal((await f.invoke('spawn_agent', spawn)).isError, true);
  assert.equal(f.calls.length, 1);
});

test('controlled mutations consume approved PermissionService outcomes and readonly runs cannot request them', async () => {
  const operation = {
    action: 'create',
    name: 'repo-reader',
    description: 'Read',
    instructions: 'Check README',
    tools: ['Read'],
    enable: true,
  };
  const f = fixture();
  assert.notEqual((await f.invoke('manage_agent', { operation })).isError, true);
  assert.equal(f.permissions.length, 1);
  assert.equal(f.permissions[0]?.kind, 'mcp');
  assert.match(f.permissions[0]?.command ?? '', /repo-reader\nRead\n版本 frozen\ninstruction diff/);
  f.deny();
  assert.equal((await f.invoke('manage_agent', { operation })).isError, true);
  const readonly = fixture('readonly');
  assert.equal((await readonly.invoke('manage_agent', { operation })).isError, true);
  assert.equal((await readonly.invoke('spawn_agent', { ...spawn, readOnly: false })).isError, true);
  assert.deepEqual(readonly.permissions, []);
  assert.deepEqual(readonly.calls, []);
  assert.notEqual(
    (await readonly.invoke('manage_agent', { operation: { action: 'list' } })).isError,
    true,
  );
});

test('special-purpose and diagnostic entry points do not mount team tools', () => {
  const { host } = fixture();
  for (const run of [
    { ...host.run, purpose: 'plan-proposal' as const },
    { ...host.run, literalInitialPrompt: true as const },
    { ...host.run, retryOf: 'older-run' },
  ]) {
    assert.equal(
      buildRunMcpTools({ ...host, run }).mcpInputs.has('mcp__atelier__spawn_agent'),
      false,
    );
  }
});
