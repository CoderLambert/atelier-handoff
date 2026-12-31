/**
 * @file 组装 Atelier 运行时并注册 HTTP 领域路由。
 * @implementation 运行时先备份待升级数据库，任务经验按运行时订阅完成事件，关停时释放复盘监听器和项目学习请求。
 * @updated 2027-01-01T02:24:13+08:00
 */
import { createExperienceService, bindMemoryLearning } from '#server/modules/memory/index.js';
import { randomBytes } from 'node:crypto';
import { createPluginWsUpgradeRoute } from './http/plugins/ws-transport.js';
import { createProjectRoutes } from './http/projects/routes.js';
import { createRequestHandler } from './http/request-handler.js';
import { buildFeatureRoutes } from './http/feature-routes.js';
import { buildRuntimeRoutes } from './http/runtime-routes.js';
import { createRuntimeHttpServer } from './http/server.js';
import { validateTerminalUpgrade } from './http/terminal/upgrade.js';
import { registerUpgradeDispatcher } from './http/upgrade-dispatcher.js';
import { disposeOxfmtLspPool } from './modules/lsp/index.js';
import { createRunControls } from './modules/runs/index.js';
import { createProjectService } from './modules/projects/service.js';
import {
  createGetSessionSnapshot,
  createSessionAttachments,
  createSessionLifecycle,
} from './modules/sessions/index.js';
import { createTerminalUpgradeRoute } from '#server/http/terminal/ws-transport.js';
import { pickProjectDirectory } from './infra/attachments/project-picker.js';
import { createSessionDeletionRuntime } from './runtime/session-deletion-runtime.js';
import { createAppLifecycle } from './runtime/app-shutdown.js';
import { createBranchOrchestrationRuntime } from './runtime/branch-orchestration-runtime.js';
import { createTicketRuntime } from './runtime/ticket-runtime.js';
import { createMessageRuntime } from './runtime/message-runtime.js';
import { createTelegramRuntime } from './runtime/telegram-runtime.js';
import { createCoreRuntimeServices } from './runtime/core-services.js';
import type { CreateAppOptions } from './runtime/types.js';
import { Store } from './store.js';
import { getPlatformCapabilities } from './infra/platform/capabilities.js';
import { shutdownTerminal } from './runtime/shutdown-terminal.js';

export async function createApp(options: CreateAppOptions) {
  const desktopPaired = Boolean(options.desktopPairing);
  const platformCaps = getPlatformCapabilities();
  const nativeExecution = !!options.nativeExecution && desktopPaired && platformCaps.os !== 'other';
  let shuttingDown = false;
  const isShuttingDown = () => shuttingDown;
  const store = await Store.openRuntime(options.data);
  store.recover();
  let scheduler: { wake(): void } | undefined;
  const {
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
  } = await createCoreRuntimeServices({
    options,
    store,
    desktopPaired,
    nativeExecution,
    isShuttingDown,
    getScheduler: () => scheduler,
  });
  const learning = bindMemoryLearning(store, gateway);
  const experience = createExperienceService(store, (run) => worktrees.verifyRun(run));
  runner.learning = learning;
  runner.experience = experience;
  const csrfToken = randomBytes(32).toString('hex');
  const { createRun, queue, queueScheduler, readQueue } = createMessageRuntime({
    store,
    worktrees,
    files,
    agents,
    extensions,
    inheritance,
    skills,
    advisors,
    browserAccess,
    runner,
    gateway,
    messageQueue,
    execution,
    nativeExecution,
    hasRunnerFactory: Boolean(options.runnerFactory),
    isSessionDeleting: operations.isDeleting,
    isSessionConfiguring: operations.isConfiguring,
    isShuttingDown,
    wakeQueue,
  });
  scheduler = queueScheduler;
  const snapshot = createGetSessionSnapshot({
    repository: store.sessionSnapshots,
    readTransaction: store.readTransaction,
    boundAgent: (projectId, revisionId) => agents.binding(agents.revision(projectId, revisionId)),
    latestAgent: (projectId, agentId) => agents.card(projectId, agentId),
    queue: readQueue,
  });
  const lifecycle = createSessionLifecycle({
    store,
    worktrees,
    agents,
    terminals,
    forks,
    messageQueue,
    operations,
    nativeExecution,
    sameSessionRunning: execution.sameSessionRunning,
    isShuttingDown,
    onSessionArchived: (id) => schedulesRuntime.service.pauseForArchivedSession(id),
  });
  const scheduleScheduler = schedulesRuntime.attach({ createSession: lifecycle.create, createRun });
  const runControls = createRunControls({
    store,
    runner,
    nativeExecution,
    createRun,
    desktopPlan: desktopPaired && platformCaps.os !== 'other',
    messageQueue,
  });
  const projects = createProjectService(store);
  const projectRoutes = createProjectRoutes({
    projects,
    store,
    worktrees,
    browserAccess,
    pickDirectory: options.pickDirectory ?? pickProjectDirectory,
    onDirectoryPicked: plugins.externalPluginInstaller.authorizeLocalPath,
    isShuttingDown,
  });
  const channels = createTelegramRuntime(store, lifecycle, createRun, nativeExecution, agents, {
    desktopPaired,
    runControls,
    permissions,
    scheduleAlerts: schedulesRuntime.telegramAlerts,
  });
  const ticketsRuntime = createTicketRuntime({ store, worktrees, createRun, runControls, runner });
  const branchOrchestrationRuntime = createBranchOrchestrationRuntime({ store, runner });
  const deletion = createSessionDeletionRuntime({
    store,
    operations,
    files,
    terminals,
    forks,
    participants: [schedulesRuntime.deletionParticipant, ticketsRuntime.deletionParticipant],
  });
  deletion.start();
  const streams = new Set<Parameters<ReturnType<typeof createRequestHandler>>[1]>();
  const { server, hasWrites, stopListening, drainConnections } = createRuntimeHttpServer(
    createRequestHandler({
      root: options.root,
      csrfToken,
      desktopPairing: options.desktopPairing,
      automationToken: options.automationToken,
      isShuttingDown,
      routes: buildRuntimeRoutes({
        memory: { learning, experience },
        store,
        projects,
        projectRoute: projectRoutes.route,
        lsp,
        gateway,
        csrfToken,
        streams,
        terminals,
        skills,
        advisors,
        inheritance,
        nativeExecution,
        desktopPaired,
        ...buildFeatureRoutes(branchOrchestrationRuntime, channels, ticketsRuntime),
        wakeQueue,
        isShuttingDown,
        agents,
        extensions,
        mcpSessions,
        publicSourceFetch: options.publicSourceFetch,
        worktrees,
        commitAnalyses,
        lifecycle,
        deletion,
        snapshot,
        forks,
        createRun,
        operations,
        queue,
        files,
        attachments: createSessionAttachments({ store, agents, files, operations, messageQueue }),
        schedules: schedulesRuntime.service,
        scheduleScheduler,
        runControls,
        permissions,
        ...plugins,
      }),
    }),
    streams,
  );
  const validateUpgrade = (req: Parameters<typeof validateTerminalUpgrade>[1]) =>
    validateTerminalUpgrade(server, req, isShuttingDown);
  const upgradeTransport = registerUpgradeDispatcher(
    server,
    [
      createTerminalUpgradeRoute(terminals, { validateUpgrade }),
      createPluginWsUpgradeRoute({
        lifecycle: plugins.pluginLifecycle,
        workerHost: plugins.externalPluginWorkerHost,
        validateUpgrade,
      }),
    ],
    { isShuttingDown },
  );
  const { close, prepareDevelopmentRestart } = createAppLifecycle({
    store,
    hasWrites,
    hasActiveTerminals: () =>
      terminals.hasActiveProcesses() || Boolean(pluginHostServices?.terminal.hasActiveProcesses()),
    stopListening,
    drainConnections,
    onBeforeClose: () => {
      experience.close();
      learning.shutdown();
      projectRoutes.cancelPicker();
      commitAnalyses.close();
      queueScheduler.detachRunnerEvents();
      ticketsRuntime.close();
      plugins.externalPluginWorkerHost.terminateAll();
      pluginHostServices?.dispose();
    },
    shutdownTasks: () => [
      channels?.close(),
      deletion.close(),
      runner.shutdown(),
      gateway.dispose(),
      queueScheduler.waitForDrain(),
      scheduleScheduler.stop(),
      branchOrchestrationRuntime.close(),
      shutdownTerminal(terminals),
      pluginHostServices?.terminal.closeAll(),
      lsp.disposeAll(),
      disposeOxfmtLspPool(),
      upgradeTransport.dispose(),
    ],
    shutdownMcp: () => mcpSessions.shutdown(),
    setShuttingDown: () => void (shuttingDown = true),
    isShuttingDown,
  });
  return {
    server,
    store,
    permissions,
    files,
    runner,
    lsp,
    schedules: schedulesRuntime.service,
    scheduleScheduler,
    close,
    prepareDevelopmentRestart,
    syncDesktopPluginPolicies,
    pluginStorage: plugins.pluginStorage,
    externalPluginInstaller: plugins.externalPluginInstaller,
    externalPluginWorkerHost: plugins.externalPluginWorkerHost,
    pluginHostServices,
  };
}
