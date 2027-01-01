/**
 * @file 装配 Atelier 运行时的核心领域服务、执行槽位、工作树与终端。
 * @implementation 沿用单一执行槽、工作树和审批服务，在显式启用的桌面运行时装配并回收协作调度器，支持本机引擎隔离并为运行器绑定项目角色查询。
 * @updated 2027-01-02T14:30:00+08:00
 */
import { interopSessions } from './interop/sessions.js';
import { createInteropRuntime } from './interop/service.js';
import { realpath } from 'node:fs/promises';
import { type Run } from '#shared/types.js';
import { AgentProfiles } from '#server/infra/agent/profiles.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { desktopBrowserEnabled } from '#server/infra/desktop/browser.js';
import { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import { getPlatformCapabilities } from '#server/infra/platform/capabilities.js';
import { McpSessions } from '#server/infra/skills/extension-mcp.js';
import { ProjectExtensions } from '#server/infra/skills/extensions.js';
import { SkillInheritance } from '#server/infra/skills/inheritance.js';
import { createAdvisorService } from '#server/modules/advisors/index.js';
import { CommitAnalysisSessions, DevelopmentWorktrees } from '#server/modules/git/index.js';
import {
  createCollaborationRuntime,
  type StartRun,
  AgentRunner,
  createExecutionSlots,
  MessageQueue,
} from '#server/modules/runs/index.js';
import { createSchedulesRuntime } from '#server/modules/schedules/index.js';
import {
  type SessionLifecycle,
  SessionForks,
  createSessionOperations,
  forkSessionTranscriptForRun,
} from '#server/modules/sessions/index.js';
import { createSkillScope } from '#server/modules/skills/index.js';
import { TerminalManager, defaultQuickCommandsStore } from '#server/modules/terminal/index.js';
import type { Store } from '#server/store.js';
import { createRuntimeGateway } from './gateway-runtime.js';
import { createLspRuntime } from './lsp-runtime.js';
import {
  createWorkbenchPluginRuntime,
  registerBuiltinPluginLifecycleHooks,
} from './plugin-hooks.js';
import type { CreateAppOptions } from './types.js';

export async function createCoreRuntimeServices({
  options,
  store,
  desktopPaired,
  nativeExecution,
  isShuttingDown,
  getScheduler,
}: {
  options: CreateAppOptions;
  store: Store;
  desktopPaired: boolean;
  nativeExecution: boolean;
  isShuttingDown: () => boolean;
  getScheduler: () => { wake(): void } | undefined;
}) {
  const platformCaps = getPlatformCapabilities();
  const plugins = createWorkbenchPluginRuntime({
    dataDir: options.data,
    store,
    publicSourceFetch: options.publicSourceFetch,
  });
  const lsp = createLspRuntime(store, options.data);
  const messageQueue = new MessageQueue(store);
  const mcpSessions = new McpSessions();
  const commitAnalyses = new CommitAnalysisSessions();
  const wakeQueue = () => getScheduler()?.wake();
  const operations = createSessionOperations(store.repos.sessionDeletion.contains, wakeQueue);
  const hasPending = messageQueue.hasPending.bind(messageQueue);
  const execution = createExecutionSlots({
    store,
    directory: (session, scope): string => worktrees.directory(session, scope),
    assertUnlocked: (path): void => worktrees.assertUnlocked(path),
    hasPending,
    usingForkSource: (id): boolean => forks.usingSource(id),
  });
  const worktrees = new DevelopmentWorktrees(store, await realpath(store.directory), {
    inUse: execution.directoryInUse,
    closeDirectory: (path) => mcpSessions.closeDirectory(path),
    released: wakeQueue,
  });
  const forks = new SessionForks(store, undefined, hasPending, (session, scope) =>
    worktrees.resolveSession(session, scope),
  );
  await forks.recover();
  await worktrees.recover();
  const verifyWorkspace = (run: Run) => worktrees.verifyRun(run);
  const permissions = new PermissionService(store, options.permissionTtlMs, verifyWorkspace);
  const files = new FileRecords(store);
  const browserAccess = new DesktopBrowserAccess(
    store,
    () => desktopPaired && desktopBrowserEnabled(),
  );
  const extensions = new ProjectExtensions(store, desktopPaired);
  extensions.assignLegacyProviders();
  const agents = new AgentProfiles(store, extensions);
  const inheritance = new SkillInheritance(store.skillInheritance);
  const advisors = createAdvisorService();
  const skills = createSkillScope({
    store,
    worktrees,
    agents,
    extensions,
    inheritance,
    nativeExecution,
  });
  const schedulesRuntime = createSchedulesRuntime({
    store,
    agents,
    nativeExecution,
    sameSessionRunning: execution.sameSessionRunning,
    isShuttingDown,
  });
  const interop = createInteropRuntime(
    desktopPaired && nativeExecution && !options.runnerFactory,
    options.data,
  );
  const runner =
    options.runnerFactory?.(store, permissions, files) ??
    new AgentRunner(
      store,
      permissions,
      files,
      mcpSessions,
      browserAccess,
      verifyWorkspace,
      (id) => (hasPending(id) ? wakeQueue() : undefined),
      schedulesRuntime.mcpHost,
      undefined,
      forkSessionTranscriptForRun,
      interop.factories,
    );
  runner.pluginLifecycle = plugins.pluginLifecycle;
  runner.pluginStorage = plugins.pluginStorage;
  runner.pluginWorkerHost = plugins.externalPluginWorkerHost;
  const gateway = createRuntimeGateway(store, runner, nativeExecution, options.magpie);
  const terminals = new TerminalManager({
    store,
    worktrees,
    supported: nativeExecution && platformCaps.supportsTerminal,
    unavailableReason: !desktopPaired
      ? 'desktop-required'
      : !platformCaps.supportsTerminal
        ? 'platform-unsupported'
        : 'native-execution-disabled',
    isSessionDeleting: operations.isDeleting,
  });
  Object.assign(runner, {
    terminals,
    lsp,
    quickCommands: defaultQuickCommandsStore,
    listProfiles: (projectId: string) => agents.list(projectId),
    teamModelCatalog: async () => {
      const config = gateway.effectiveConfig();
      const catalog = await gateway.models(false);
      return { catalog, config, magpieOrigin: gateway.magpie };
    },
    resolveModelPricing: (
      modelId: string,
      config?: Parameters<typeof gateway.resolveModelPricing>[1],
    ) => gateway.resolveModelPricing(modelId, config),
  });
  const { syncDesktopPluginPolicies, pluginHostServices } = registerBuiltinPluginLifecycleHooks({
    pluginLifecycle: plugins.pluginLifecycle,
    terminals,
    commitAnalyses,
    worktrees,
    schedules: schedulesRuntime.service,
    dataDir: options.data,
    projects: { getProject: (id) => store.get('projects', id) },
    terminalSupported: nativeExecution && platformCaps.supportsTerminal,
    workerHost: plugins.externalPluginWorkerHost,
  });
  if (pluginHostServices)
    plugins.bindSecretCleaner((id) => pluginHostServices.container.clearPluginCredentials(id));

  let collaboration: ReturnType<typeof createCollaborationRuntime> | undefined;
  return {
    platformCaps,
    interop: {
      async close() {
        await Promise.all([collaboration?.close(), interop.close()]);
      },
      sessions: (lifecycle: SessionLifecycle, createRun: StartRun) => {
        collaboration ??= createCollaborationRuntime({
          store,
          runner,
          createRun,
          execution,
          messageQueue,
          worktrees,
          isShuttingDown,
          profileId: interop.profileId,
          enabled:
            process.env.ATELIER_INTEROP_COLLABORATION === '1' &&
            desktopPaired &&
            nativeExecution &&
            !options.runnerFactory,
        });
        runner.collaboration = collaboration.bind;
        return {
          collaboration,
          local: interop.local,
          ...interopSessions({
            store,
            interop,
            lifecycle,
            operations,
            worktrees,
            terminals,
            pluginLifecycle: plugins.pluginLifecycle,
            gateway,
            nativeExecution,
            isShuttingDown,
          }),
        };
      },
    },
    plugins,
    lsp,
    messageQueue,
    mcpSessions,
    commitAnalyses,
    wakeQueue,
    operations,
    execution,
    worktrees,
    forks,
    permissions,
    files,
    browserAccess,
    extensions,
    agents,
    inheritance,
    advisors,
    skills,
    schedulesRuntime,
    runner,
    gateway,
    terminals,
    syncDesktopPluginPolicies,
    pluginHostServices,
  };
}
