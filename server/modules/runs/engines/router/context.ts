/**
 * @file 为可信外部引擎工厂提供单轮工作区与受控工具宿主。
 * @implementation 外部引擎按代次绑定协作工具和逐次审批，沿用插件开关、工作区及取消状态复核。
 * @updated 2027-01-01T03:22:44+08:00
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { pluginServices } from '#server/modules/runs/runner/plugin-services.js';
import type { Run } from '#shared/types.js';
import type { AgentRunContext } from '#server/modules/runs/runner/types.js';
import { createRunPlanning } from '#server/modules/runs/plan/planning.js';
import { unsupported, validateOwner } from './selection.js';
import type { createTrace } from './trace.js';
import type { Binding, EngineContext } from './types.js';

export function createEngineContext(
  ctx: AgentRunContext,
  run: Run,
  binding: Binding,
  workingDirectory: string,
  signal: AbortSignal,
  trace: ReturnType<typeof createTrace>,
  validate?: () => void,
): EngineContext {
  const { store } = ctx;
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const toolSignal = () => toolContext.getStore() ?? signal;
  function getCurrentRun() {
    toolSignal().throwIfAborted();
    validate?.();
    return validateOwner(ctx, run, binding, workingDirectory);
  }
  function verifyCurrent() {
    getCurrentRun();
  }
  async function verifyDispatch() {
    verifyCurrent();
    if (run.workspacePath) await ctx.verifyWorkspace?.(run);
    verifyCurrent();
  }
  const { recorder, getTool, event } = trace;
  const host: EngineContext['host'] = {
    workingDirectory,
    signal,
    getCurrentRun,
    recorder,
    event,
    permissions: ctx.permissions,
    permissionStatus(id) {
      const permissionId = getTool(id).permissionId;
      return permissionId ? store.get('permissions', permissionId).status : undefined;
    },
  };
  const plugins = pluginServices(ctx, run.projectId);
  const planning = createRunPlanning(store, run, verifyCurrent);
  return {
    binding: structuredClone(binding),
    run,
    workingDirectory,
    signal,
    verifyCurrent,
    verifyDispatch,
    host,
    toolHost(approve) {
      verifyCurrent();
      return {
        run,
        projectId: run.projectId,
        runScope: binding.scope,
        workingDirectory,
        native: false,
        automaticApproval: false,
        getCurrentRun,
        allowed: (capability) =>
          planning.allowed(capability) &&
          (capability === 'read' ||
            capability === 'search' ||
            capability === 'plan' ||
            (capability === 'command' && run.mode === 'edit')),
        verifyCurrent,
        verifyDispatch,
        signal,
        toolSignal,
        toolContext,
        branchSignal: () => undefined,
        toolWork: new Map(),
        sendInsertion: () => {},
        claimTool: () => undefined,
        finishTool: recorder.finishTool,
        pagedOutputIds: recorder.pagedOutputIds,
        cleanError: ctx.cleanError,
        updatePlan: planning.updatePlan,
        requestClarification: unsupported,
        getTool,
        getExtension: (id) => store.get('extensions', id),
        event,
        hasActiveUiClient: () => false,
        ...plugins,
        isPluginEnabled: (id, projectId = run.projectId) =>
          projectId === run.projectId && plugins.isPluginEnabled(id, projectId),
        approve,
        writeProject: (effect) => ctx.writes.run(verifyDispatch, effect, workingDirectory),
        artifacts: ctx.files,
        mcp: [],
        skillBindings: [],
        readSkillBindings: () => [],
        weatherEnabled: false,
        packages: new Map(),
        storage: store.directory,
        executePackage: unsupported,
        lsp: ctx.lsp,
        collaboration: ctx.collaboration?.(run, binding.engine, approve),
        terminals: ctx.terminals,
      };
    },
  };
}
