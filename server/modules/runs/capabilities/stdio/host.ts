/**
 * @file 为外部引擎创建单轮工作台工具宿主。
 * @implementation 固定目录及内置来源，复核实时范围、终端开关和工作树，保留同一终端观察记录及独立宿主审批。
 * @updated 2027-01-01T03:11:44+08:00
 */
import { runScopeKey } from '#shared/run/scope.js';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import type { EngineContext } from '#server/modules/runs/engines/router/types.js';
import { terminalTargetBaseline } from '#server/modules/runs/mcp-tools/terminal-tools.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';
import { denied } from '../authorization/check.js';
import { buildRunToolCatalog } from '../catalog/index.js';
import type { DispatchHost } from '../dispatch/types.js';

export const lspTools = [
  'lsp_diagnostics',
  'lsp_hover',
  'lsp_definition',
  'lsp_references',
  'lsp_document_symbols',
];
export const terminalTools = [
  'terminal_list',
  'terminal_snapshot',
  'terminal_wait_any',
  'terminal_input',
];
export function isApprovedBuiltin(tool: ToolDescriptor) {
  const { source, publicName, revision, access } = tool;
  if (
    source.sourceKind !== 'builtin' ||
    revision !== '1' ||
    source.localName !== publicName ||
    tool.scope !== 'workspace'
  )
    return false;
  if (source.ownerId === 'atelier.lsp') return lspTools.includes(publicName) && access === 'read';
  return (
    source.ownerId === 'atelier.terminal' &&
    terminalTools.includes(publicName) &&
    access === (publicName === 'terminal_input' ? 'approval' : 'read')
  );
}

export function createDispatchHost(context: EngineContext): DispatchHost {
  const { binding, run, host } = context;
  const { sessionId, scope, generation, engine } = binding;
  let instance: RunMcpToolHost | undefined;
  return {
    ...host,
    resolve() {
      context.verifyCurrent();
      return { sessionId, scope, generation, engine, runId: run.id, actor: { kind: 'main' } };
    },
    tools(approve) {
      if (instance) denied();
      instance = context.toolHost((operation, signal) =>
        approve({ ...operation, requireManual: true }, signal),
      );
      return buildRunToolCatalog(instance).tools;
    },
    authorize(tool, execution) {
      const current = host.getCurrentRun();
      if (
        !instance ||
        execution.actor.kind !== 'main' ||
        !isApprovedBuiltin(tool) ||
        !instance.allowed('read') ||
        current.approvalMode ||
        current.executor === 'native-v1' ||
        current.retryOf ||
        scope.kind !== 'workspace' ||
        scope.projectId !== current.projectId
      )
        return;
      if (tool.source.ownerId === 'atelier.lsp') {
        if (!instance.lsp?.verifyWorktree || scope.worktreeId) return;
        instance.lsp.verifyWorktree(scope.projectId, context.workingDirectory);
      } else {
        if (
          engine !== 'codex' ||
          !instance.terminals ||
          !instance.isPluginEnabled?.('atelier.terminal', current.projectId)
        )
          return;
        if (tool.access === 'approval' && (!instance.allowed('command') || current.mode !== 'edit'))
          return;
      }
      return tool;
    },
    async verifyTarget(tool, args, execution) {
      await context.verifyDispatch();
      if (tool.publicName === 'terminal_input') {
        if (!instance?.terminals) denied();
        return terminalTargetBaseline(instance.terminals, args, execution);
      }
      return runScopeKey(scope);
    },
    prepareApproval(tool) {
      if (isApprovedBuiltin(tool) && tool.publicName === 'terminal_input') return 'handler';
      return;
    },
  };
}
