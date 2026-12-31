/**
 * @file 验证 Atelier MCP 工具的渐进式延迟加载策略与 SDK 元数据注入。
 * @implementation 覆盖披露策略单测与 buildRunMcpTools/buildPlanEditTools 集成校验，确认大工具集按单工具 alwaysLoad + searchHint 分层披露而小工具集保持常驻。
 * @updated 2026-12-30T22:27:00-06:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import test from 'node:test';
import {
  ALWAYS_LOAD_MCP_TOOLS,
  ATELIER_MCP_INSTRUCTIONS,
  MCP_DEFERRED_LOADING_THRESHOLD,
  resolveToolDisclosureExtras,
  resolveToolSearchHint,
  shouldAlwaysLoadMcpServer,
} from '../server/modules/runs/mcp-tools/disclosure-policy.js';
import {
  buildPlanEditTools,
  buildRunMcpTools,
  planEditServerName,
  type RunMcpToolHost,
} from '../server/modules/runs/mcp-tools/index.js';
import type { EnabledMcp } from '../server/infra/skills/extensions.js';
import { buildRunSdkToolOptions } from '../server/modules/runs/sdk/tool-options.js';
import type { Extension, Run } from '../shared/types.js';

interface RegisteredToolMetaEntry {
  _meta?: Record<string, unknown>;
}

interface SdkServerInternalInstance {
  _registeredTools?: Record<string, RegisteredToolMetaEntry>;
  server?: { _instructions?: string };
}

function createMinimalHost(overrides: Partial<RunMcpToolHost> = {}): RunMcpToolHost {
  const run: Run = {
    id: 'run-deferred',
    sessionId: 'session-deferred',
    projectId: 'project-deferred',
    prompt: '',
    status: 'running',
    mode: 'edit',
    approvalMode: 'automatic',
    createdAt: '2026-12-30T00:00:00Z',
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'https://example.invalid', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
  const mcpServer: EnabledMcp = {
    kind: 'mcp',
    id: 'mcp-1',
    projectId: 'project-deferred',
    name: 'data',
    description: '',
    source: 'atelier',
    enabled: true,
    version: 1,
    status: 'connected',
    shareAcrossProjects: false,
    transport: { type: 'stdio', command: 'fixture', args: [], envNames: [] },
    allowedTools: [{ name: 'lookup', access: 'read' }],
    tools: [{ name: 'lookup', description: 'Look up a value.', inputSchema: { type: 'object' } }],
  };
  const extensions = new Map<string, Extension>([[mcpServer.id, mcpServer]]);
  const cancellation = new AbortController();
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const unexpected = (): never => {
    throw new Error('unexpected fixture call');
  };
  return {
    run,
    projectId: run.projectId,
    workingDirectory: '/workspace',
    native: false,
    automaticApproval: true,
    allowed: (capability) => capability !== 'command',
    verifyCurrent: () => {},
    verifyDispatch: async () => {},
    signal: cancellation.signal,
    toolSignal: () => toolContext.getStore() ?? cancellation.signal,
    branchSignal: () => undefined,
    toolContext,
    toolWork: new Map(),
    commands: new Set(),
    sendInsertion: () => {},
    claimTool: () => undefined,
    finishTool: () => undefined,
    cleanError: (error) => (error instanceof Error ? error.message : 'failed'),
    pagedOutputIds: new Set(),
    updatePlan: unexpected,
    requestClarification: (question) => question,
    getTool: unexpected,
    getExtension: (id) => extensions.get(id) ?? unexpected(),
    event: () => {},
    approve: async () => {},
    writeProject: unexpected,
    artifacts: { publish: unexpected, publishScreenshot: unexpected, toolOutput: unexpected },
    mcp: [mcpServer],
    skillBindings: [],
    readSkillBindings: () => [],
    weatherEnabled: true,
    packages: new Map(),
    storage: '/data',
    executePackage: unexpected,
    ...overrides,
  };
}

test('disclosure policy keeps core tool set bounded and preserves caller annotations', () => {
  assert.ok(ALWAYS_LOAD_MCP_TOOLS.size <= MCP_DEFERRED_LOADING_THRESHOLD);
  const core = resolveToolDisclosureExtras('read_tool_output', {
    annotations: { readOnlyHint: true },
  });
  assert.equal(core?.alwaysLoad, true);
  assert.deepEqual(core?.annotations, { readOnlyHint: true });

  const deferred = resolveToolDisclosureExtras('list_scheduled_tasks', {
    annotations: { readOnlyHint: true },
  });
  assert.equal(deferred?.alwaysLoad, undefined);
  assert.ok(deferred?.searchHint && deferred.searchHint.length > 0);
  assert.deepEqual(deferred?.annotations, { readOnlyHint: true });

  const overridden = resolveToolDisclosureExtras('list_scheduled_tasks', {
    alwaysLoad: true,
    searchHint: 'custom hint',
  });
  assert.equal(overridden?.alwaysLoad, true);
  assert.equal(overridden?.searchHint, 'custom hint');

  const explicitlyDeferred = resolveToolDisclosureExtras('read_tool_output', {
    alwaysLoad: false,
  });
  assert.equal(explicitlyDeferred.alwaysLoad, false);
  assert.ok(explicitlyDeferred.searchHint && explicitlyDeferred.searchHint.length > 0);
});

test('disclosure policy resolves bilingual search hints for all deferred domains', () => {
  const samples = [
    'list_scheduled_tasks',
    'snippet_list_packs',
    'lsp_definition',
    'terminal_input',
    'list_tickets',
    'branch_wave_status',
    'quick_command_run',
    'browser_navigate',
    'open_workbench_panel',
    'skill_search',
    'skill_tool_0_lookup',
    'external_0_1',
    'plugin_storage_get',
    'weather_lookup',
  ];
  for (const name of samples) {
    const hint = resolveToolSearchHint(name);
    assert.ok(hint && hint.trim().length > 0, `expected non-empty searchHint for ${name}`);
  }
  assert.equal(shouldAlwaysLoadMcpServer(new Array(MCP_DEFERRED_LOADING_THRESHOLD) as never), true);
  assert.equal(
    shouldAlwaysLoadMcpServer(new Array(MCP_DEFERRED_LOADING_THRESHOLD + 1) as never),
    false,
  );
});

test('buildRunMcpTools defers non-core tools in full runs and attaches domain instructions', () => {
  const host = createMinimalHost();
  const { mcpTools, mcpServers } = buildRunMcpTools(host);
  assert.ok(mcpTools.length > MCP_DEFERRED_LOADING_THRESHOLD);

  const serverConfig = mcpServers.atelier as { instance?: SdkServerInternalInstance } | undefined;
  assert.ok(serverConfig?.instance?._registeredTools, 'expected registered tools on atelier MCP');
  assert.equal(serverConfig.instance.server?._instructions, ATELIER_MCP_INSTRUCTIONS);

  const registered = serverConfig.instance._registeredTools;
  assert.equal(registered.request_clarification?._meta?.['anthropic/alwaysLoad'], true);
  assert.equal(registered.read_tool_output?._meta?.['anthropic/alwaysLoad'], true);
  assert.equal(registered.render_ui?._meta?.['anthropic/alwaysLoad'], true);

  assert.equal(registered.weather_lookup?._meta?.['anthropic/alwaysLoad'], undefined);
  assert.ok(registered.weather_lookup?._meta?.['anthropic/searchHint']);

  assert.equal(registered.external_0_0?._meta?.['anthropic/alwaysLoad'], undefined);
  assert.ok(registered.external_0_0?._meta?.['anthropic/searchHint']);

  assert.equal(registered.open_workbench_panel?._meta?.['anthropic/alwaysLoad'], undefined);
  assert.ok(registered.open_workbench_panel?._meta?.['anthropic/searchHint']);
});

test('small MCP toolsets (plan-proposal and plan-edit) stay alwaysLoad without extra search hop', () => {
  const host = createMinimalHost();
  const proposal = buildRunMcpTools({
    ...host,
    run: { ...host.run, purpose: 'plan-proposal' },
  });
  assert.ok(proposal.mcpTools.length <= MCP_DEFERRED_LOADING_THRESHOLD);
  const proposalServer = proposal.mcpServers.atelier as
    | { instance?: SdkServerInternalInstance }
    | undefined;
  for (const [toolName, entry] of Object.entries(
    proposalServer?.instance?._registeredTools ?? {},
  )) {
    assert.equal(
      entry._meta?.['anthropic/alwaysLoad'],
      true,
      `expected small proposal server tool ${toolName} to stay alwaysLoad`,
    );
  }

  const editTools = buildPlanEditTools(host);
  const editServer = editTools.servers[planEditServerName] as
    | { instance?: SdkServerInternalInstance }
    | undefined;
  assert.equal(
    editServer?.instance?._registeredTools?.delete_file?._meta?.['anthropic/alwaysLoad'],
    true,
  );
});

test('workspace-free MCP toolset stays alwaysLoad and SDK options include ToolSearch when MCP servers exist', () => {
  const host = createMinimalHost({
    projectId: null,
    runScope: { kind: 'workspace-free', scopeId: 'wf-1' },
    run: {
      ...createMinimalHost().run,
      projectId: null,
      workspaceFreePolicy: 'cross_project_readonly',
    },
  });
  const wf = buildRunMcpTools(host);
  assert.ok(wf.mcpTools.length <= MCP_DEFERRED_LOADING_THRESHOLD);
  const wfServer = wf.mcpServers.atelier as { instance?: SdkServerInternalInstance } | undefined;
  for (const [toolName, entry] of Object.entries(wfServer?.instance?._registeredTools ?? {})) {
    assert.equal(
      entry._meta?.['anthropic/alwaysLoad'],
      true,
      `expected workspace-free tool ${toolName} to stay alwaysLoad`,
    );
  }

  const withMcp = buildRunSdkToolOptions({
    native: false,
    read: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: wf.mcpServers,
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(withMcp.tools) && withMcp.tools.includes('ToolSearch'));

  const withoutMcp = buildRunSdkToolOptions({
    native: false,
    read: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(withoutMcp.tools) && !withoutMcp.tools.includes('ToolSearch'));
});
