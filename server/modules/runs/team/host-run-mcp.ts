/**
 * @file 为父 SDK 查询装配宿主提供的项目 MCP 服务。
 * @implementation 绑定当前项目、运行和审批作用域，让执行流程只负责 SDK 生命周期。
 * @updated 2027-01-02T14:30:00+08:00
 */
import type { Run } from '#shared/types.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import { executeSkillPackage } from '#server/infra/skills/package-runtime.js';
import { readSkillToolBindings } from '#server/infra/skills/tool-bindings.js';
import type { RunMcpToolHost } from '../mcp-tools/index.js';
import type { RunExecutionContext } from '../run-execution-scope.js';
import { pluginServices } from '../runner/plugin-services.js';
import type { AgentRunContext } from '../runner/types.js';

export function parentMcpServices(
  ctx: AgentRunContext,
  run: Run,
  {
    projectId,
    runScope,
    workingDirectory,
    skillBindings,
    weatherEnabled,
    packages,
  }: RunExecutionContext,
  mcp: RunMcpToolHost['mcp'],
  artifacts: FileRecords,
) {
  const { store } = ctx;
  const sessionId = run.sessionId;
  const getCurrentRun = () => store.get('runs', run.id);
  return {
    run,
    projectId,
    runScope,
    workingDirectory,
    listProjectNames: () =>
      new Map(store.list('projects').map((project) => [project.id, project.name])),
    automaticApproval: () => getCurrentRun().approvalMode === 'automatic',
    getCurrentRun,
    getTool: (id: string) => store.get('tools', id),
    listSessionUiTools: () => store.list('tools').filter((tool) => tool.sessionId === sessionId),
    getExtension: (id: string) => store.get('extensions', id),
    event: (type: string, payload: Record<string, unknown>) =>
      store.event(run.id, sessionId, type, payload),
    hasActiveUiClient: () => store.events.listenerCount('sse.client') > 0,
    ...pluginServices(ctx, projectId),
    lsp: ctx.lsp,
    collaboration: ctx.collaboration?.(run, 'claude', (operation, scope) =>
      ctx.permissions.request(run, workingDirectory, operation, scope),
    ),
    terminals: ctx.terminals,
    quickCommands: ctx.quickCommands,
    approve: (operation, scope) => ctx.permissions.request(run, workingDirectory, operation, scope),
    artifacts,
    browserAccess: ctx.browserAccess,
    mcp,
    mcpSessions: ctx.mcpSessions,
    skillBindings,
    readSkillBindings: (id: string) =>
      projectId ? readSkillToolBindings(store, projectId, id) : [],
    weatherEnabled,
    packages,
    storage: store.directory,
    executePackage: (options) =>
      executeSkillPackage({ ...options, run, storage: store.directory, files: artifacts }),
    schedules: ctx.schedules,
    tickets: ctx.tickets,
    branchOrchestration: ctx.branchOrchestration,
  } satisfies Partial<RunMcpToolHost>;
}
