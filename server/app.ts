/**
 * @file 组装 Atelier 运行时并注册 HTTP 领域路由。
 * @implementation 装配运行时用例及存储，协调请求、连接和关停。开发重启前检查写请求、活动终端和运行，并预留关停状态。
 * @updated 2026-12-17T22:30:00+08:00
 */
import { randomBytes } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { type Run } from '../shared/types.js';
import { AgentRunner } from './infra/agent/agent.js';
import { AgentProfiles } from './infra/agent/profiles.js';
import { FileRecords } from './infra/attachments/artifacts.js';
import { desktopBrowserEnabled } from './infra/desktop/browser.js';
import { DesktopBrowserAccess } from './infra/desktop/browser-access.js';
import { McpSessions } from './infra/skills/extension-mcp.js';
import { ProjectExtensions } from './infra/skills/extensions.js';
import { createProjectRoutes } from './http/projects/routes.js';
import { createRequestHandler } from './http/request-handler.js';
import { buildRuntimeRoutes } from './http/runtime-routes.js';
import { createRuntimeHttpServer } from './http/server.js';
import { validateTerminalUpgrade } from './http/terminal/upgrade.js';
import { MessageQueue, createRunControls } from './modules/runs/index.js';
import { createExecutionSlots } from './modules/runs/execution-slots.js';
import { CommitAnalysisSessions, DevelopmentWorktrees } from './modules/git/index.js';
import { createProjectService } from './modules/projects/service.js';
import {
  SessionForks,
  createGetSessionSnapshot,
  createSessionAttachments,
  createSessionLifecycle,
  createSessionOperations,
  forkSessionTranscriptForRun,
} from './modules/sessions/index.js';
import { createAdvisorService } from './modules/advisors/index.js';
import { createSkillScope } from './modules/skills/scope.js';
import { TerminalManager } from './modules/terminal/manager.js';
import { registerTerminalTransport } from './modules/terminal/transport.js';
import { PermissionService } from './infra/agent/permissions.js';
import { pickProjectDirectory } from './infra/attachments/project-picker.js';
import { createRuntimeGateway } from './runtime/gateway-runtime.js';
import { createSessionDeletionRuntime } from './runtime/session-deletion-runtime.js';
import { createAppLifecycle } from './runtime/app-shutdown.js';
import { createTicketRuntime } from './runtime/ticket-runtime.js';
import { createMessageRuntime } from './runtime/message-runtime.js';
import { createTelegramRuntime } from './runtime/telegram-runtime.js';
import type { CreateAppOptions } from './runtime/types.js';
import { createSchedulesRuntime } from './modules/schedules/index.js';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
  createPluginStorageService,
} from './modules/plugins/index.js';
import { authenticatedGithubFetch } from './infra/skills/github-public-auth.js';
import { SkillInheritance } from './infra/skills/inheritance.js';
import { Store } from './store.js';
import { getPlatformCapabilities } from './infra/platform/capabilities.js';
import { registerBuiltinPluginLifecycleHooks } from './runtime/plugin-hooks.js';
import { shutdownTerminal } from './runtime/shutdown-terminal.js';
export async function createApp(options: CreateAppOptions) {
  const desktopPaired = Boolean(options.desktopPairing);
  const platformCaps = getPlatformCapabilities();
  const nativeExecution = !!options.nativeExecution && desktopPaired && platformCaps.os !== 'other';
  let shuttingDown = false;
  const isShuttingDown = () => shuttingDown;
  const store = new Store(options.data);
  store.recover();
  const pluginLifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
  });
  const pluginStorage = createPluginStorageService({
    repo: store.plugins,
    lifecycle: pluginLifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
  });
  const pluginFetch: typeof fetch = (input, init) => {
    const baseFetch = options.publicSourceFetch ?? fetch;
    const githubAuth = store.githubPublicAuth.read();
    if (githubAuth && !options.publicSourceFetch) {
      return authenticatedGithubFetch(githubAuth, baseFetch)(input, init);
    }
    return baseFetch(input, init);
  };
  const externalPluginInstaller = createExternalPluginInstallerService({
    dataDir: options.data,
    repo: store.plugins,
    lifecycle: pluginLifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    fetchImpl: pluginFetch,
  });
  const externalPluginWorkerHost = createExternalPluginWorkerHost({
    lifecycle: pluginLifecycle,
  });
  const messageQueue = new MessageQueue(store);
  const mcpSessions = new McpSessions();
  const commitAnalyses = new CommitAnalysisSessions();
  let scheduler: { wake(): void } | undefined;
  const wakeQueue = () => scheduler?.wake();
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
    );
  runner.pluginLifecycle = pluginLifecycle;
  runner.pluginStorage = pluginStorage;
  runner.pluginWorkerHost = externalPluginWorkerHost;
  const csrfToken = randomBytes(32).toString('hex');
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
  const { syncDesktopPluginPolicies } = registerBuiltinPluginLifecycleHooks({
    pluginLifecycle,
    terminals,
    commitAnalyses,
    worktrees,
    schedules: schedulesRuntime.service,
  });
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
    isShuttingDown,
  });
  const channels = createTelegramRuntime(store, lifecycle, createRun, nativeExecution, agents, {
    desktopPaired,
    runControls,
    permissions,
    scheduleAlerts: schedulesRuntime.telegramAlerts,
  });
  const ticketsRuntime = createTicketRuntime({ store, worktrees, createRun, runControls, runner });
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
      isShuttingDown,
      routes: buildRuntimeRoutes({
        store,
        projects,
        projectRoute: projectRoutes.route,
        gateway,
        csrfToken,
        streams,
        terminals,
        skills,
        advisors,
        inheritance,
        nativeExecution,
        desktopPaired,
        channelRoute: channels?.route,
        ticketRoute: ticketsRuntime.route,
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
        pluginLifecycle,
        pluginStorage,
        externalPluginInstaller,
        externalPluginWorkerHost,
      }),
    }),
    streams,
  );
  const terminalTransport = registerTerminalTransport(server, terminals, {
    validateUpgrade: (req) => validateTerminalUpgrade(server, req, isShuttingDown),
  });
  const { close, prepareDevelopmentRestart } = createAppLifecycle({
    store,
    hasWrites,
    hasActiveTerminals: () => terminals.hasActiveProcesses(),
    stopListening,
    drainConnections,
    onBeforeClose: () => {
      projectRoutes.cancelPicker();
      commitAnalyses.close();
      queueScheduler.detachRunnerEvents();
      ticketsRuntime.close();
      externalPluginWorkerHost.terminateAll();
    },
    shutdownTasks: () => [
      channels?.close(),
      deletion.close(),
      runner.shutdown(),
      gateway.dispose(),
      queueScheduler.waitForDrain(),
      scheduleScheduler.stop(),
      shutdownTerminal(terminals),
      terminalTransport.dispose(),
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
    schedules: schedulesRuntime.service,
    scheduleScheduler,
    close,
    prepareDevelopmentRestart,
    syncDesktopPluginPolicies,
    pluginStorage,
    externalPluginInstaller,
    externalPluginWorkerHost,
  };
}
