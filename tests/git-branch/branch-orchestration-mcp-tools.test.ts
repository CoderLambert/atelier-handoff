/**
 * @file 验证并行分支编排主会话极简 MCP 工具（branch_wave_status / branch_wave_act）的按需挂载、冷却保护与安全权限边界（UT-11）。
 * @implementation 覆盖双入口实际注册、普通会话免挂载、活跃波次/意图按需挂载、只读标注与紧凑负载、refresh 冷却、plan 模式隐藏 act、schema 层剔除高风险动作及 verify/follow_up 审批与浏览器控制权校验。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import test from 'node:test';
import { z } from 'zod';
import { buildRunMcpTools } from '#server/modules/runs/mcp-tools/index.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import type { ActiveBranchWaveSummaryResponse } from '#shared/branch-orchestration/index.js';
import type { Run } from '#shared/types.js';
import {
  registerBranchOrchestrationTools,
  shouldRegisterBranchOrchestrationTools,
} from '#server/modules/runs/mcp-tools/branch-orchestration-tools.js';
import type {
  BranchOrchestrationToolService,
  CustomToolRegistrar,
  McpTools,
  ParseMcpInput,
  RunMcpToolHost,
  ToolRegistration,
} from '#server/modules/runs/mcp-tools/types.js';

interface RegisteredToolHarness {
  name: string;
  description: string;
  annotations?: Record<string, unknown>;
  parse: ParseMcpInput;
  invoke: (args: Record<string, unknown>) => Promise<{
    isError?: boolean;
    output?: unknown;
    error?: string;
  }>;
}

function registerToolsForTest(host: RunMcpToolHost) {
  const registry = new Map<string, RegisteredToolHarness>();
  const mcpTools: McpTools = [];
  const custom: CustomToolRegistrar = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: S,
    handler: (args: z.infer<z.ZodObject<S>>, id: string, sdkPromptId?: string) => Promise<unknown>,
    extras?: Parameters<CustomToolRegistrar>[4],
  ) => {
    const strictSchema = z.strictObject(schema);
    const parse: ParseMcpInput = (input) => strictSchema.parse(input);
    const harness: RegisteredToolHarness = {
      name,
      description,
      annotations: extras?.annotations as Record<string, unknown> | undefined,
      parse,
      invoke: async (args) => {
        try {
          const parsed = strictSchema.parse(args);
          const output = await handler(parsed as z.infer<z.ZodObject<S>>, 'tc-1');
          return { output };
        } catch (error) {
          return {
            isError: true,
            error: host.cleanError(error),
          };
        }
      },
    };
    registry.set(name, harness);
    return { name } as McpTools[number];
  };

  const registration: ToolRegistration = {
    custom,
    path: z.string().min(1).max(1000),
    reason: z.string().min(1).max(1000),
    mcpTools,
  };

  registerBranchOrchestrationTools(host, registration);
  return { registry, mcpTools };
}

function createRun(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    mode: 'edit',
    prompt: '请帮我优化按钮样式',
    status: 'running',
    createdAt: '2026-12-23T05:00:00.000Z',
    updatedAt: '2026-12-23T05:00:00.000Z',
    browserRevision: 'rev-1',
    ...overrides,
  } as Run;
}

function createSampleSummary(
  overrides: Partial<ActiveBranchWaveSummaryResponse> = {},
): ActiveBranchWaveSummaryResponse {
  return {
    projectId: 'proj-1',
    autoScheduled: true,
    nextPollInSec: 12,
    unacknowledgedEventCount: 1,
    waves: [
      {
        waveId: 'wave-1',
        projectId: 'proj-1',
        title: 'Parallel Auth & UI',
        parentBranch: 'main',
        status: 'active',
        autoScheduled: true,
        nextPollInSec: 12,
        unacknowledgedEventCount: 1,
        tasks: [
          {
            taskId: 'task-1',
            waveId: 'wave-1',
            title: 'Implement OAuth flow',
            branchName: 'feat/oauth-login',
            executor: 'cloud-web',
            status: 'needs_approval',
            tabId: 'tab-1',
            sessionUrl: 'https://gemini.google.com/app/abc',
            commitSha: '1234567890abcdef',
            turnCount: 1,
            maxTurns: 3,
            pendingApproval: {
              id: 'appr-1',
              detectedAt: '2026-12-23T05:01:00.000Z',
              summary: 'Run npm test',
              riskLevel: 'low',
              actions: [{ role: 'button', name: 'Allow', kind: 'approve' }],
            },
            stalled: false,
            stalledSince: null,
            pausedByHuman: false,
            tabDetached: false,
            lastError: null,
            needsAttention: true,
          },
        ],
      },
    ],
    tasksByTabId: {},
    ...overrides,
  };
}

function createHost(
  overrides: {
    run?: Partial<Run>;
    projectId?: string | null;
    pluginEnabled?: boolean;
    branchOrchestration?: Partial<BranchOrchestrationToolService>;
    approve?: RunMcpToolHost['approve'];
    browserVerify?: (projectId: string, revision: string) => void;
  } = {},
) {
  const calls = {
    approve: [] as unknown[],
    browserVerify: [] as Array<{ projectId: string; revision: string }>,
    refresh: [] as Array<{ projectId: string; waveId?: string }>,
    followUp: [] as Array<{ waveId: string; taskId: string; prompt: string }>,
    verify: [] as Array<{ waveId: string; taskId: string; fetchRemote?: boolean }>,
    close: [] as Array<{ waveId: string; taskId: string; reason?: string }>,
    reopen: [] as Array<{ waveId: string; taskId: string }>,
  };
  const abortController = new AbortController();
  const summary = createSampleSummary();
  const branchOrchestration: BranchOrchestrationToolService = {
    hasActiveWaves: () => true,
    getActiveSummary: () => summary,
    refreshStatus: async (projectId, waveId) => {
      calls.refresh.push({ projectId, ...(waveId ? { waveId } : {}) });
      return { refreshed: true, cooldownRemainingSec: 0 };
    },
    sendTaskFollowUp: async (_projectId, waveId, taskId, input) => {
      calls.followUp.push({ waveId, taskId, prompt: input.prompt });
      return { taskId, status: 'running', turnCount: 2, maxTurns: 3 };
    },
    verifyTask: async (_projectId, waveId, taskId, input) => {
      calls.verify.push({
        waveId,
        taskId,
        ...(input?.fetchRemote !== undefined ? { fetchRemote: input.fetchRemote } : {}),
      });
      return { taskId, status: 'verified', passed: true, summary: 'All checks passed' };
    },
    closeTask: (_projectId, waveId, taskId, input) => {
      calls.close.push({ waveId, taskId, ...(input?.reason ? { reason: input.reason } : {}) });
      return { taskId, status: 'closed' };
    },
    reopenTask: (_projectId, waveId, taskId) => {
      calls.reopen.push({ waveId, taskId });
      return { taskId, status: 'draft' };
    },
    ...overrides.branchOrchestration,
  };

  const host: RunMcpToolHost = {
    run: createRun(overrides.run),
    projectId: overrides.projectId === undefined ? 'proj-1' : overrides.projectId,
    workingDirectory: '/tmp/project',
    native: true,
    automaticApproval: false,
    allowed: () => true,
    verifyCurrent: () => {},
    verifyDispatch: async () => {},
    signal: abortController.signal,
    toolSignal: () => abortController.signal,
    branchSignal: () => undefined,
    toolContext: new AsyncLocalStorage<AbortSignal>(),
    toolWork: new Map(),
    sendInsertion: () => {},
    claimTool: () => ({ id: 'tc-1' }),
    finishTool: () => undefined,
    cleanError: (error) => (error instanceof Error ? error.message : String(error)),
    pagedOutputIds: new Set(),
    updatePlan: () => {},
    requestClarification: () => 'clarify-1',
    getTool: () => {
      throw new Error('not used');
    },
    getExtension: () => {
      throw new Error('not used');
    },
    event: () => {},
    isPluginEnabled: (pluginId) =>
      pluginId === 'atelier.browser' ? (overrides.pluginEnabled ?? true) : true,
    approve:
      overrides.approve ??
      (async (operation) => {
        calls.approve.push(operation);
        return { allowed: true };
      }),
    writeProject: async (effect) => effect(),
    artifacts: {
      publish: async () => {
        throw new Error('not used');
      },
      publishScreenshot: async () => {
        throw new Error('not used');
      },
      toolOutput: async () => {
        throw new Error('not used');
      },
    },
    browserAccess: {
      signal: () => abortController.signal,
      verify: (projectId, revision) => {
        calls.browserVerify.push({ projectId, revision });
        overrides.browserVerify?.(projectId, revision);
      },
    },
    mcp: [],
    skillBindings: [],
    readSkillBindings: () => [],
    weatherEnabled: false,
    packages: new Map(),
    storage: '/tmp/storage',
    executePackage: async () => ({}),
    branchOrchestration,
  };

  return { host, calls };
}

test('UT-11: unmounted when no active waves and prompt has no branch orchestration intent', () => {
  const { host } = createHost({
    run: { prompt: '帮我把按钮改成圆角' },
    branchOrchestration: { hasActiveWaves: () => false },
  });
  assert.equal(shouldRegisterBranchOrchestrationTools(host), false);
  const { registry } = registerToolsForTest(host);
  assert.equal(registry.size, 0);
});

test('UT-11: unmounted on scheduled runs or when atelier.browser plugin is disabled', () => {
  const scheduled = createHost({
    run: {
      prompt: '查看当前并行分支波次状态',
      scheduleMeta: {
        taskId: 'sch-1',
        taskName: 'Monitor Wave',
        triggerKind: 'scheduled',
        scheduledFor: '2026-12-23T05:00:00.000Z',
      },
    },
    branchOrchestration: { hasActiveWaves: () => true },
  });
  assert.equal(shouldRegisterBranchOrchestrationTools(scheduled.host), false);
  assert.equal(registerToolsForTest(scheduled.host).registry.size, 0);

  const disabledPlugin = createHost({
    run: { prompt: '查看当前并行分支波次状态' },
    pluginEnabled: false,
    branchOrchestration: { hasActiveWaves: () => true },
  });
  assert.equal(shouldRegisterBranchOrchestrationTools(disabledPlugin.host), false);
  assert.equal(registerToolsForTest(disabledPlugin.host).registry.size, 0);
});

test('UT-11: mounts on prompt intent even without active waves, and hides branch_wave_act in plan mode', () => {
  const planHost = createHost({
    run: { mode: 'readonly', prompt: '检查一下刚才创建的并行分支波次进度' },
    branchOrchestration: { hasActiveWaves: () => false },
  });
  assert.equal(shouldRegisterBranchOrchestrationTools(planHost.host), true);
  const { registry } = registerToolsForTest(planHost.host);
  const statusTool = registry.get('branch_wave_status');
  const actTool = registry.get('branch_wave_act');
  assert.ok(statusTool, 'branch_wave_status should be registered in plan mode');
  assert.equal(actTool, undefined, 'branch_wave_act must NOT be registered in plan mode');
  assert.deepEqual(statusTool.annotations, {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
  });
});

test('UT-11: branch_wave_status returns compact payload with scheduler metadata and enforces refresh cooldown', async () => {
  let refreshCount = 0;
  const { host } = createHost({
    branchOrchestration: {
      refreshStatus: async () => {
        refreshCount += 1;
        if (refreshCount === 1) return { refreshed: true, cooldownRemainingSec: 0 };
        return { refreshed: false, cooldownRemainingSec: 5 };
      },
    },
  });
  const { registry } = registerToolsForTest(host);
  const statusTool = registry.get('branch_wave_status');
  assert.ok(statusTool);

  const first = await statusTool.invoke({ refresh: true });
  assert.equal(first.isError, undefined);
  const firstPayload = first.output as Record<string, unknown>;
  assert.equal(firstPayload.autoScheduled, true);
  assert.equal(firstPayload.nextPollInSec, 12);
  assert.equal(firstPayload.refreshed, true);
  assert.equal(firstPayload.cooldownRemainingSec, 0);
  const waves = firstPayload.waves as Array<{ tasks: Array<Record<string, unknown>> }>;
  assert.equal(waves.length, 1);
  assert.equal(waves[0]?.tasks[0]?.branchName, 'feat/oauth-login');
  assert.equal(waves[0]?.tasks[0]?.commitSha, '12345678');
  assert.equal(waves[0]?.tasks[0]?.turn, '1/3');
  assert.equal(waves[0]?.tasks[0]?.pendingApproval, 'Run npm test');

  const second = await statusTool.invoke({ refresh: true });
  assert.equal(second.isError, undefined);
  const secondPayload = second.output as Record<string, unknown>;
  assert.equal(secondPayload.refreshed, false);
  assert.equal(secondPayload.cooldownRemainingSec, 5);
});

test('UT-11: branch_wave_act rejects approve_low_risk/merge/rollback at schema level', () => {
  const { host } = createHost({ run: { mode: 'edit' } });
  const { registry } = registerToolsForTest(host);
  const actTool = registry.get('branch_wave_act');
  assert.ok(actTool, 'branch_wave_act should exist in edit mode');

  for (const forbidden of ['approve_low_risk', 'merge', 'rollback']) {
    assert.throws(() => {
      actTool.parse({ action: forbidden, waveId: 'wave-1', taskId: 'task-1' });
    }, `expected schema to reject forbidden action ${forbidden}`);
  }

  const parsed = actTool.parse({
    action: 'follow_up',
    waveId: 'wave-1',
    taskId: 'task-1',
    prompt: '请补充单元测试',
  });
  assert.equal(parsed.action, 'follow_up');
});

test('UT-11: branch_wave_act verify triggers host.approve and follow_up verifies browserAccess', async () => {
  const { host, calls } = createHost({ run: { mode: 'edit' } });
  const { registry } = registerToolsForTest(host);
  const actTool = registry.get('branch_wave_act');
  assert.ok(actTool);

  const verifyResult = await actTool.invoke({
    action: 'verify',
    waveId: 'wave-1',
    taskId: 'task-1',
    fetchRemote: true,
  });
  assert.equal(verifyResult.isError, undefined);
  assert.equal(calls.approve.length, 1, 'verify must request host.approve');
  assert.equal(calls.verify.length, 1);
  assert.equal(calls.verify[0]?.fetchRemote, true);

  const followUpResult = await actTool.invoke({
    action: 'follow_up',
    waveId: 'wave-1',
    taskId: 'task-1',
    prompt: '修复 lint 报错',
  });
  assert.equal(followUpResult.isError, undefined);
  assert.equal(calls.browserVerify.length, 1, 'follow_up must verify browserAccess');
  assert.deepEqual(calls.browserVerify[0], { projectId: 'proj-1', revision: 'rev-1' });
  assert.equal(calls.followUp.length, 1);

  const closeResult = await actTool.invoke({
    action: 'close',
    waveId: 'wave-1',
    taskId: 'task-1',
    reason: 'Superseded',
  });
  assert.equal(closeResult.isError, undefined);
  assert.equal(calls.close.length, 1);

  const reopenResult = await actTool.invoke({
    action: 'reopen',
    waveId: 'wave-1',
    taskId: 'task-1',
  });
  assert.equal(reopenResult.isError, undefined);
  assert.equal(calls.reopen.length, 1);
});

test('UT-11: branch_wave_act follow_up fails closed when browserAccess.verify rejects', async () => {
  const { host, calls } = createHost({
    run: { mode: 'edit' },
    browserVerify: () => {
      throw new Error('浏览器控制权已失效');
    },
  });
  const { registry } = registerToolsForTest(host);
  const actTool = registry.get('branch_wave_act');
  assert.ok(actTool);

  const result = await actTool.invoke({
    action: 'follow_up',
    waveId: 'wave-1',
    taskId: 'task-1',
    prompt: '继续实现',
  });
  assert.equal(result.isError, true);
  assert.equal(calls.followUp.length, 0);
});

test('UT-11: both run catalogs register the branch tools allowed by the current mode', () => {
  for (const mode of ['edit', 'readonly'] as const) {
    const { host } = createHost({ run: { mode } });
    const catalog = buildRunToolCatalog(host);
    const claude = buildRunMcpTools(host);
    const expected =
      mode === 'edit' ? ['branch_wave_status', 'branch_wave_act'] : ['branch_wave_status'];
    assert.deepEqual(
      [...catalog.tools.keys()].filter((name) => name.startsWith('branch_wave_')),
      expected,
    );
    assert.deepEqual(
      claude.mcpTools.map((tool) => tool.name).filter((name) => name.startsWith('branch_wave_')),
      expected,
    );
    assert.equal(claude.mcpInputs.has('mcp__atelier__branch_wave_act'), mode === 'edit');
  }
});
