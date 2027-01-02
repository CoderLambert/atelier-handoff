/**
 * @file 验证 B09 SDK Tasks DAG 按需开关、权限门控、增量图同步与恢复一致性。
 * @implementation 覆盖 createRunPlanning 边界、RunTaskGraph 增量状态机、子代理工具权限与 RunToolHooks 拦截同步。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HookInput } from '@anthropic-ai/claude-agent-sdk';
import { createRunPlanning } from '../../server/modules/runs/plan/planning.js';
import { RunTaskGraph, sdkTaskGraphTools } from '../../server/modules/runs/plan/task-graph.js';
import { buildSubagentToolLists } from '../../server/modules/runs/sdk/tool-options.js';
import { createRunToolHooks } from '../../server/modules/runs/tools/hooks.js';
import type { Store } from '../../server/store.js';
import type { Run, Step } from '../../shared/types.js';

function makeRun(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    sessionId: 'session-1',
    projectId: 'project-1',
    prompt: 'test',
    status: 'running',
    mode: 'edit',
    createdAt: '2026-12-14T00:00:00Z',
    startedAt: '2026-12-14T00:00:00Z',
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway: 'http://127.0.0.1:4000',
      model: 'claude-sonnet-4-6',
      managedGateway: false,
      limitExecution: false,
      maxTurns: 30,
      timeoutMs: 60_000,
    },
    ...overrides,
  };
}

function makeFakeStore(run: Run) {
  const events: Array<{ type: string; payload: unknown }> = [];
  let currentRun = run;
  return {
    events,
    getRun: () => currentRun,
    store: {
      transaction<T>(fn: () => T): T {
        return fn();
      },
      update(_table: string, _id: string, patch: Partial<Run>) {
        currentRun = { ...currentRun, ...patch };
        return currentRun as never;
      },
      event(_runId: string, _sessionId: string, type: string, payload: unknown) {
        events.push({ type, payload });
      },
    } as unknown as Pick<Store, 'transaction' | 'update' | 'event'>,
  };
}

test('createRunPlanning keeps TodoWrite by default and enables Tasks DAG only when opted in with delegate', () => {
  const baseRun = makeRun({ taskPlanning: { mode: 'auto' } });
  const fake = makeFakeStore(baseRun);

  const defaultPlanning = createRunPlanning(fake.store, baseRun, () => {}, { delegate: true });
  assert.equal(defaultPlanning.taskGraphEnabled, false);
  assert.equal(defaultPlanning.enableTasksEnv, '0');
  assert.deepEqual(defaultPlanning.enabledNativeTools, ['TodoWrite']);
  assert.deepEqual(defaultPlanning.disabledNativeTools, [...sdkTaskGraphTools]);

  const optedInNoDelegate = createRunPlanning(
    fake.store,
    makeRun({ taskPlanning: { mode: 'auto', taskGraph: true } }),
    () => {},
    { delegate: false },
  );
  assert.equal(optedInNoDelegate.taskGraphEnabled, false);
  assert.equal(optedInNoDelegate.enableTasksEnv, '0');

  const optedInWithDelegate = createRunPlanning(
    fake.store,
    makeRun({ taskPlanning: { mode: 'auto', taskGraph: true } }),
    () => {},
    { delegate: true },
  );
  assert.equal(optedInWithDelegate.taskGraphEnabled, true);
  assert.equal(optedInWithDelegate.enableTasksEnv, '1');
  assert.deepEqual(optedInWithDelegate.enabledNativeTools, [...sdkTaskGraphTools]);
  assert.deepEqual(optedInWithDelegate.disabledNativeTools, ['TodoWrite']);

  const modeOff = createRunPlanning(
    fake.store,
    makeRun({ taskPlanning: { mode: 'off', taskGraph: true } }),
    () => {},
    { delegate: true },
  );
  assert.equal(modeOff.taskGraphEnabled, false);
  assert.equal(modeOff.enableTasksEnv, '0');
  assert.deepEqual(modeOff.enabledNativeTools, []);
  assert.equal(modeOff.disabledNativeTools.length, 5);
});

test('buildSubagentToolLists scopes TaskList/TaskGet/TaskUpdate to taskGraph mode', () => {
  const emptyMcp = new Map();
  const off = buildSubagentToolLists({
    native: false,
    canRead: true,
    canSearch: true,
    hasAttachments: false,
    taskGraph: false,
    mcpInputs: emptyMcp,
  });
  assert.equal(off.exploreTools.includes('TaskList'), false);
  assert.equal(off.workerTools.includes('TaskUpdate'), false);

  const on = buildSubagentToolLists({
    native: false,
    canRead: true,
    canSearch: true,
    hasAttachments: false,
    taskGraph: true,
    mcpInputs: emptyMcp,
  });
  assert.equal(on.exploreTools.includes('TaskList'), true);
  assert.equal(on.exploreTools.includes('TaskGet'), true);
  assert.equal(on.exploreTools.includes('TaskUpdate'), false);
  assert.equal(on.workerTools.includes('TaskUpdate'), true);
  assert.equal(on.workerTools.includes('TaskCreate'), false);
});

test('RunTaskGraph applies incremental TaskCreate/TaskUpdate/delete and restores from persisted Run.plan', () => {
  const graph = new RunTaskGraph();

  let steps = graph.applyToolResult(
    'TaskCreate',
    { subject: 'Inspect schema', description: 'Check DB tables' },
    { task: { id: '1', subject: 'Inspect schema' } },
  );
  assert.deepEqual(steps, [{ id: '1', content: 'Inspect schema', status: 'pending' }]);

  steps = graph.applyToolResult(
    'TaskCreate',
    { subject: 'Implement API', description: 'Add route' },
    { task: { id: '2', subject: 'Implement API' } },
  );
  steps = graph.applyToolResult(
    'TaskUpdate',
    { taskId: '2', addBlockedBy: ['1'], owner: 'worker-a', status: 'in_progress' },
    { success: true },
  );
  assert.deepEqual(steps, [
    { id: '1', content: 'Inspect schema', status: 'pending' },
    {
      id: '2',
      content: 'Implement API',
      status: 'in_progress',
      blockedBy: ['1'],
      owner: 'worker-a',
    },
  ]);

  // Resume from persisted plan
  const resumed = new RunTaskGraph(steps as Step[]);
  const afterBlocks = resumed.applyToolResult(
    'TaskCreate',
    { subject: 'Run tests' },
    { task: { id: '3', subject: 'Run tests' } },
  );
  assert.equal(afterBlocks?.length, 3);
  const afterDelete = resumed.applyToolResult(
    'TaskUpdate',
    { taskId: '1', status: 'deleted' },
    { success: true },
  );
  assert.deepEqual(afterDelete, [
    { id: '2', content: 'Implement API', status: 'in_progress', owner: 'worker-a' },
    { id: '3', content: 'Run tests', status: 'pending' },
  ]);
});

test('RunToolHooks enforces permissions and syncs TaskCreate/TaskUpdate including subagent claims', async () => {
  const run = makeRun({ taskPlanning: { mode: 'auto', taskGraph: true } });
  const fake = makeFakeStore(run);
  const planning = createRunPlanning(fake.store, run, () => {}, { delegate: true });
  const controller = new AbortController();
  const subagentSignal = new AbortController().signal;

  const hooks = createRunToolHooks({
    run,
    projectId: 'project-1',
    sessionId: 'session-1',
    workingDirectory: '/tmp',
    native: false,
    delegate: true,
    sdkSessionId: 'sdk-1',
    signal: controller.signal,
    store: {
      get: () => fake.getRun(),
      event: fake.store.event,
    } as never,
    files: {} as never,
    documentPaths: new Map(),
    candidates: new Map(),
    skillCalls: new Map(),
    verifyCurrent: () => {},
    taskGraph: planning.taskGraph,
    updatePlan: planning.updatePlan,
    allowed: planning.allowed,
    subagents: {
      actor: (agentId: string) =>
        agentId === 'sub-1' ? { id: 'subagent-1', kind: 'worker' } : undefined,
      ensureBranchSignal: () => subagentSignal,
    } as never,
    turn: {
      isClosing: false,
      onToolBoundary: () => {},
      sendInsertion: () => {},
    } as never,
    ledger: {
      hasSeenTool: () => false,
      recordBlockedTool: () => {},
    } as never,
    toolGate: {} as never,
    mcpInputs: new Map(),
    exploreTools: ['Read', 'TaskList', 'TaskGet'],
    workerTools: ['Read', 'TaskList', 'TaskGet', 'TaskUpdate'],
    pagedOutputIds: new Set(),
    appToolId: (id, agentId) => (agentId ? `${agentId}:${id}` : id),
    createTool: () => ({}) as never,
    finishTool: () => undefined,
    finishWithBashLog: async () => undefined,
    finishBashTask: async () => {},
    feedbackFor: () => undefined,
    cleanError: (error) => (error instanceof Error ? error.message : String(error)),
  });

  const pre = hooks.PreToolUse?.[0]?.hooks?.[0];
  const post = hooks.PostToolUse?.[0]?.hooks?.[0];
  assert.ok(pre && post);

  // TodoWrite is denied in taskGraph mode
  const todoDenied = (await pre(
    {
      hook_event_name: 'PreToolUse',
      session_id: 'sdk-1',
      tool_name: 'TodoWrite',
      tool_use_id: 'u1',
      tool_input: { todos: [{ content: 'a', status: 'pending' }] },
    } as HookInput,
    'u1',
    { signal: controller.signal },
  )) as { hookSpecificOutput?: { permissionDecision?: string } };
  assert.equal(todoDenied.hookSpecificOutput?.permissionDecision, 'deny');

  // Subagent cannot call TaskCreate
  const subCreateDenied = (await pre(
    {
      hook_event_name: 'PreToolUse',
      session_id: 'sdk-1',
      agent_id: 'sub-1',
      tool_name: 'TaskCreate',
      tool_use_id: 'u2',
      tool_input: { subject: 'x', description: 'y' },
    } as HookInput,
    'u2',
    { signal: controller.signal },
  )) as { hookSpecificOutput?: { permissionDecision?: string } };
  assert.equal(subCreateDenied.hookSpecificOutput?.permissionDecision, 'deny');

  // Parent TaskCreate + Subagent TaskUpdate syncs to Run.plan
  const parentAllowed = (await pre(
    {
      hook_event_name: 'PreToolUse',
      session_id: 'sdk-1',
      tool_name: 'TaskCreate',
      tool_use_id: 'u3',
      tool_input: { subject: 'Audit auth', description: 'Check routes' },
    } as HookInput,
    'u3',
    { signal: controller.signal },
  )) as { hookSpecificOutput?: { permissionDecision?: string } };
  assert.equal(parentAllowed.hookSpecificOutput?.permissionDecision, 'allow');

  await post(
    {
      hook_event_name: 'PostToolUse',
      session_id: 'sdk-1',
      tool_name: 'TaskCreate',
      tool_use_id: 'u3',
      tool_input: { subject: 'Audit auth', description: 'Check routes' },
      tool_response: { task: { id: '1', subject: 'Audit auth' } },
    } as HookInput,
    'u3',
    { signal: controller.signal },
  );

  await post(
    {
      hook_event_name: 'PostToolUse',
      session_id: 'sdk-1',
      agent_id: 'sub-1',
      tool_name: 'TaskUpdate',
      tool_use_id: 'u4',
      tool_input: { taskId: '1', owner: 'worker-1', status: 'completed' },
      tool_response: { success: true, taskId: '1', updatedFields: ['owner', 'status'] },
    } as HookInput,
    'u4',
    { signal: controller.signal },
  );

  assert.deepEqual(fake.getRun().plan, [
    { id: '1', content: 'Audit auth', status: 'completed', owner: 'worker-1' },
  ]);
  assert.equal(fake.events.filter((e) => e.type === 'plan.updated').length, 2);
});
