/**
 * @file 核对工作台动作、LSP 工具与宿主 SDK 权限。
 * @implementation 核对工作台动作、LSP 处理器、协作父子角色与关闭时的内置工具注册结果，以及 SDK 权限矩阵。
 * @updated 2027-01-01T03:22:44+08:00
 */
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { allWorkbenchActions } from '#shared/actions/index.js';
import { PLUGIN_CAPABILITY_MATRIX, evaluatePluginCapability } from '#shared/plugins/index.js';
import type { AtelierHostWorkbenchDiagnosticsApi } from '#shared/plugins/host-sdk/index.js';
import { registerLspTools } from '#server/modules/runs/mcp-tools/lsp-tools.js';
import { registerWorkbenchActionTools } from '#server/modules/runs/mcp-tools/workbench-action-tools.js';
import type { RunMcpToolHost, ToolRegistration } from '#server/modules/runs/mcp-tools/types.js';

function unexpected(): never {
  throw new Error('Inventory must never dispatch tools');
}
function capture(register: (registration: ToolRegistration) => void) {
  const handlers = new Set<ToolRegistration['mcpTools'][number]>();
  const registration: ToolRegistration = {
    path: z.string(),
    reason: z.string(),
    mcpTools: [],
    custom(name, description, schema, handler, extras) {
      const entry = tool(name, description, schema, unexpected, extras);
      if (typeof handler === 'function') handlers.add(entry);
      return entry;
    },
  };
  register(registration);
  return registration.mcpTools.map((t) => ({ name: t.name, hasHandler: handlers.has(t) }));
}
export function createInventoryHost(enabled: boolean, projectId: string | null) {
  const host: RunMcpToolHost = {
    run: {
      id: 'inventory',
      sessionId: 'inventory',
      projectId,
      prompt: '',
      status: 'running',
      mode: 'readonly',
      createdAt: '2027-01-01T00:00:00Z',
      startedAt: null,
      endedAt: null,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: { gateway: '', model: 'inventory', maxTurns: 1, timeoutMs: 1000 },
    },
    projectId,
    isPluginEnabled: () => enabled,
    workingDirectory: '',
    native: false,
    automaticApproval: false,
    allowed: unexpected,
    verifyCurrent: unexpected,
    verifyDispatch: unexpected,
    signal: AbortSignal.abort(),
    toolSignal: unexpected,
    branchSignal: unexpected,
    toolContext: { run: unexpected },
    toolWork: new Map(),
    sendInsertion: unexpected,
    claimTool: unexpected,
    finishTool: unexpected,
    cleanError: unexpected,
    pagedOutputIds: new Set(),
    updatePlan: unexpected,
    requestClarification: unexpected,
    getTool: unexpected,
    getExtension: unexpected,
    event: unexpected,
    approve: unexpected,
    writeProject: unexpected,
    artifacts: { publish: unexpected, publishScreenshot: unexpected, toolOutput: unexpected },
    mcp: [],
    skillBindings: [],
    readSkillBindings: unexpected,
    weatherEnabled: false,
    packages: new Map(),
    storage: '',
    executePackage: unexpected,
  };
  return host;
}

function workbench(enabled: boolean, projectId: string | null) {
  const host = createInventoryHost(enabled, projectId);
  return capture((registration) => registerWorkbenchActionTools(host, registration));
}

const diagnosticTools = [
  ['list', 'lsp_diagnostics'],
  ['getDefinition', 'lsp_definition'],
  ['getReferences', 'lsp_references'],
  ['getHover', 'lsp_hover'],
  ['getDocumentSymbols', 'lsp_document_symbols'],
] as const satisfies readonly (readonly [keyof AtelierHostWorkbenchDiagnosticsApi, string])[];

export function auditWorkbench() {
  const failures: { owner: string; name: string; reason: string }[] = [];
  const enabled = workbench(true, 'inventory');
  const disabled = workbench(false, 'inventory');
  const noProject = workbench(true, null);
  const captured = capture((registration) =>
    registerLspTools(
      {
        projectId: 'inventory',
        verifyCurrent: unexpected,
        toolSignal: unexpected,
        workingDirectory: '/inventory',
        lsp: {
          verifyWorktree: unexpected,
          getDiagnostics: unexpected,
          getDefinition: unexpected,
          getReferences: unexpected,
          getHover: unexpected,
          getDocumentSymbols: unexpected,
        },
      },
      registration,
    ),
  );
  const actions = allWorkbenchActions.map((action) => {
    const name = action.llmToolName ?? null;
    const llm = action.exposure.some((surface) => surface === 'llm');
    if (llm !== Boolean(name))
      failures.push({ owner: 'workbench', name: action.id, reason: 'invalid-exposure' });
    return {
      id: action.id,
      name,
      pluginId: action.pluginId,
      status: !llm
        ? 'ui-only'
        : enabled.some((t) => t.name === name && t.hasHandler)
          ? 'registered'
          : 'missing-handler',
    };
  });
  const diagnostics = diagnosticTools.map(([method, name]) => {
    const registered = captured.some((t) => t.name === name && t.hasHandler);
    return {
      method,
      name,
      status: registered ? 'registered' : 'missing-handler',
      required: true,
    };
  });
  function verify(owner: string, tools: ReturnType<typeof capture>, required: readonly string[]) {
    for (const name of new Set([...required, ...tools.map((t) => t.name)])) {
      const found = tools.filter((t) => t.name === name);
      if (required.filter((candidate) => candidate === name).length > 1)
        failures.push({ owner, name, reason: 'name-conflict' });
      else if (!required.includes(name))
        failures.push({ owner, name, reason: 'unexpected-exposure' });
      else if (found.length !== 1 || !found[0]?.hasHandler)
        failures.push({
          owner,
          name,
          reason: found.length > 1 ? 'duplicate-handler' : 'missing-handler',
        });
    }
  }
  const names = actions.flatMap((action) => (action.name ? [action.name] : []));
  verify('workbench', enabled, names);
  verify(
    'workbench:disabled',
    disabled,
    actions.flatMap((a) => (!a.pluginId && a.name ? [a.name] : [])),
  );
  verify('workbench:no-project', noProject, []);
  verify(
    'lsp',
    captured,
    diagnostics.map((d) => d.name),
  );
  const expected = [
    'agent_list',
    'agent_delegate',
    'agent_send',
    'agent_status',
    'agent_wait',
    'agent_result',
    'agent_cancel',
  ];
  const reply = ['agent_send', 'agent_status', 'agent_result'];
  function collaborationTools(mode: 'parent' | 'child' | 'off') {
    const host = createInventoryHost(true, 'inventory');
    host.allowed = (capability) => capability === 'read';
    if (mode === 'parent') host.run.mode = 'edit';
    if (mode !== 'off')
      host.collaboration = {
        can: (action) => mode === 'parent' || reply.includes('agent_' + action),
        invoke: unexpected,
      };
    return [...buildRunToolCatalog(host).tools.values()].flatMap(({ descriptor, handler }) => {
      const { publicName: name, source, access } = descriptor;
      if (!expected.includes(name) && source.ownerId !== 'atelier.collaboration') return [];
      if (
        source.ownerId !== 'atelier.collaboration' ||
        source.sourceKind !== 'builtin' ||
        source.localName !== name ||
        access !==
          (['agent_delegate', 'agent_send', 'agent_cancel'].includes(name) ? 'approval' : 'read')
      )
        failures.push({ owner: 'collaboration', name, reason: 'policy-mismatch' });
      return [{ name, hasHandler: typeof handler === 'function', access }];
    });
  }
  const collaboration = collaborationTools('parent');
  verify('collaboration', collaboration, expected);
  verify('collaboration:reply', collaborationTools('child'), reply);
  verify('collaboration:off', collaborationTools('off'), []);
  const sdk = Object.entries(PLUGIN_CAPABILITY_MATRIX).map(([id, descriptor]) => {
    const context = {
      pluginId: 'community.inventory',
      activeProjectId: 'inventory',
      grantedPermissions: new Set(descriptor.requiredPermissions),
    };
    const authorized = evaluatePluginCapability(id, context).allowed;
    const deniedWithoutPermission =
      descriptor.requiredPermissions.length > 0 &&
      descriptor.requiredPermissions.every(
        (permission) =>
          !evaluatePluginCapability(id, {
            ...context,
            grantedPermissions: new Set(
              descriptor.requiredPermissions.filter((p) => p !== permission),
            ),
          }).allowed,
      );
    const otherProject = evaluatePluginCapability(id, {
      ...context,
      requestedProjectId: 'other',
    }).allowed;
    if (
      descriptor.id !== id ||
      !authorized ||
      !deniedWithoutPermission ||
      otherProject !== (descriptor.projectScope === 'none')
    ) {
      failures.push({ owner: 'host-sdk', name: id, reason: 'permission-mismatch' });
    }
    return {
      ...descriptor,
      authorized,
      deniedWithoutPermission,
      otherProject,
      invocation: 'unverified',
    };
  });
  return { actions, sdk, diagnostics, collaboration, failures };
}
