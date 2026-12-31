/**
 * @file 验证 Atelier MCP 工具的渐进式延迟加载策略与 SDK 元数据注入。
 * @implementation 覆盖披露策略单测与 buildRunMcpTools/buildPlanEditTools 集成校验，确认大工具集按单工具 alwaysLoad + searchHint 分层披露而小工具集保持常驻。
 * @updated 2026-12-30T21:45:00-08:00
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
  supportsDeferredMcpToolLoading,
} from '../server/modules/runs/mcp-tools/disclosure-policy.js';
import { createControlledCanUseTool } from '../server/modules/runs/sdk/controlled-approval.js';
import { createRunToolHooks } from '../server/modules/runs/tools/hooks.js';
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
  assert.equal(explicitlyDeferred?.alwaysLoad, false);
  assert.ok(explicitlyDeferred?.searchHint && explicitlyDeferred.searchHint.length > 0);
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
    runScope: { kind: 'workspace_free' },
    run: {
      ...createMinimalHost().run,
      projectId: null,
      workspaceFreeToolPolicy: 'cross_project_readonly',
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

  const withDeferredMcp = buildRunSdkToolOptions({
    native: false,
    read: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: wf.mcpServers,
    deferredMcpTools: true,
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(withDeferredMcp.tools) && withDeferredMcp.tools.includes('ToolSearch'));

  const withEagerMcp = buildRunSdkToolOptions({
    native: false,
    read: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: wf.mcpServers,
    deferredMcpTools: false,
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(withEagerMcp.tools) && !withEagerMcp.tools.includes('ToolSearch'));

  const withoutMcp = buildRunSdkToolOptions({
    native: false,
    read: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    deferredMcpTools: true,
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(withoutMcp.tools) && !withoutMcp.tools.includes('ToolSearch'));
});

test('supportsDeferredMcpToolLoading gates by protocol, gateway host, and env overrides', () => {
  assert.equal(
    supportsDeferredMcpToolLoading(
      { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' },
      {},
    ),
    true,
  );
  assert.equal(
    supportsDeferredMcpToolLoading(
      { protocol: 'anthropic-messages', baseUrl: 'https://proxy.example.com/v1' },
      {},
    ),
    false,
  );
  assert.equal(
    supportsDeferredMcpToolLoading(
      { protocol: 'anthropic-messages', baseUrl: 'https://proxy.example.com/v1' },
      { ATELIER_ENABLE_MCP_DEFERRED_LOADING: '1' },
    ),
    true,
  );
  assert.equal(
    supportsDeferredMcpToolLoading(
      { protocol: 'openai-chat', baseUrl: 'https://api.openai.com/v1' },
      { ATELIER_ENABLE_MCP_DEFERRED_LOADING: '1' },
    ),
    false,
  );
  assert.equal(
    supportsDeferredMcpToolLoading(
      { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' },
      { ENABLE_TOOL_SEARCH: 'false' },
    ),
    false,
  );
  assert.equal(
    supportsDeferredMcpToolLoading(
      { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' },
      { ATELIER_ENABLE_MCP_DEFERRED_LOADING: '0' },
    ),
    false,
  );
});

test('buildRunMcpTools falls back to eager alwaysLoad when deferredToolLoading is false', () => {
  const host = createMinimalHost({ deferredToolLoading: false });
  const { mcpTools, mcpServers, deferredMcpTools } = buildRunMcpTools(host);
  assert.ok(mcpTools.length > MCP_DEFERRED_LOADING_THRESHOLD);
  assert.equal(deferredMcpTools, false);
  const serverConfig = mcpServers.atelier as { instance?: SdkServerInternalInstance } | undefined;
  assert.equal(serverConfig?.instance?.server?._instructions, undefined);
  for (const [toolName, entry] of Object.entries(serverConfig?.instance?._registeredTools ?? {})) {
    assert.equal(
      entry._meta?.['anthropic/alwaysLoad'],
      true,
      `expected tool ${toolName} to stay alwaysLoad when deferredToolLoading is disabled`,
    );
  }
});

test('ToolSearch is allowed in controlled approval fallback and PreToolUse/PostToolUse hooks (bypassing default-deny plugin hooks)', async () => {
  const host = createMinimalHost();
  const canUseTool = createControlledCanUseTool({
    run: host.run,
    workingDirectory: host.workingDirectory,
    runSignal: host.signal,
    permissions: {
      request: async () => {
        throw new Error('ToolSearch must not prompt for approval');
      },
    } as never,
    appToolId: (id) => id,
    branchSignal: () => undefined,
    finishTool: () => undefined,
    cleanError: (e) => (e instanceof Error ? e.message : 'failed'),
    allowed: () => true,
    isEditMode: () => false,
    verifyDispatch: async () => {},
  });
  const approval = await canUseTool('ToolSearch', { query: 'schedule' }, {
    signal: host.signal,
    toolUseID: 'tu-search-1',
  } as never);
  assert.equal(approval?.behavior, 'allow');

  let pluginHookCalled = false;
  const created: string[] = [];
  const finished: { id: string; ok: boolean }[] = [];
  const hooks = createRunToolHooks({
    pluginAgentHooks: {
      runBeforeToolCall: async () => {
        pluginHookCalled = true;
        return { action: 'deny', reason: 'default deny' };
      },
      dispatchAfterToolCall: () => {},
    } as never,
    pluginHookContext: { projectId: 'project-deferred', sessionId: 'session-deferred' } as never,
    run: host.run,
    projectId: 'project-deferred',
    sessionId: 'session-deferred',
    workingDirectory: host.workingDirectory,
    native: false,
    delegate: false,
    sdkSessionId: 'sdk-session',
    signal: host.signal,
    store: {
      get: () => host.run,
      event: () => {},
    } as never,
    files: {} as never,
    documentPaths: new Map(),
    candidates: new Map(),
    skillCalls: new Map(),
    verifyCurrent: () => {},
    allowed: () => false,
    subagents: { actor: () => undefined } as never,
    turn: { shouldAbort: () => false, sendInsertion: () => {} } as never,
    ledger: {
      hasSeenTool: () => false,
      recordBlockedTool: () => {},
    } as never,
    toolGate: { issue: () => 'ticket' } as never,
    mcpInputs: new Map(),
    exploreTools: [],
    workerTools: [],
    pagedOutputIds: new Set(),
    updatePlan: () => {},
    appToolId: (id) => id,
    createTool: (id, name) => {
      created.push(`${id}:${name}`);
      return {} as never;
    },
    finishTool: (id, ok) => {
      finished.push({ id, ok: Boolean(ok) });
      return undefined;
    },
    finishWithBashLog: async () => {},
    finishBashTask: async () => {},
    feedbackFor: () => '',
    cleanError: (e) => (e instanceof Error ? e.message : 'failed'),
  });

  const preHook = hooks.PreToolUse[0]!.hooks[0]!;
  const preRes = await preHook(
    {
      hook_event_name: 'PreToolUse',
      tool_name: 'ToolSearch',
      tool_input: { query: 'schedule' },
      tool_use_id: 'tu-search-2',
      session_id: 'sdk-session',
    } as never,
    'tu-search-2',
    { signal: host.signal },
  );
  assert.equal(pluginHookCalled, false);
  assert.equal(
    (preRes as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput
      ?.permissionDecision,
    'allow',
  );
  assert.deepEqual(created, ['tu-search-2:ToolSearch']);

  const postHook = hooks.PostToolUse[0]!.hooks[0]!;
  await postHook(
    {
      hook_event_name: 'PostToolUse',
      tool_name: 'ToolSearch',
      tool_input: { query: 'schedule' },
      tool_response: { tools: ['list_scheduled_tasks'] },
      tool_use_id: 'tu-search-2',
      session_id: 'sdk-session',
    } as never,
    'tu-search-2',
    { signal: host.signal },
  );
  assert.deepEqual(finished, [{ id: 'tu-search-2', ok: true }]);
});
