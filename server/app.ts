/**
 * @file 组装 Atelier 运行时并注册 HTTP 领域路由。
 * @implementation 装配运行时用例及存储，协调请求、连接和关停。开发重启前检查写请求、活动终端和运行，并预留关停状态。
 * @updated 2026-12-02T08:15:00-06:00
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
import { MessageQueue } from './modules/runs/message-queue.js';
import { CommitAnalysisSessions } from './modules/git/commit-analysis-sessions.js';
import { DevelopmentWorktrees } from './modules/git/development-worktrees.js';
import { createProjectService } from './modules/projects/service.js';
import { createRunControls } from './modules/runs/controls.js';
import { createExecutionSlots } from './modules/runs/execution-slots.js';
import { createSessionAttachments } from './modules/sessions/attachments.js';
import { createGetSessionSnapshot } from './modules/sessions/get-session-snapshot.js';
import { createSessionLifecycle } from './modules/sessions/lifecycle.js';
import { createSchedulesRuntime } from './modules/schedules/index.js';
import { createSessionOperations } from './modules/sessions/operations.js';
import { createSkillScope } from './modules/skills/scope.js';
import { TerminalManager } from './modules/terminal/manager.js';
import { registerTerminalTransport } from './modules/terminal/transport.js';
import { PermissionService } from './infra/agent/permissions.js';
import { pickProjectDirectory } from './infra/attachments/project-picker.js';
import { RtkSettings } from './infra/rtk/settings.js';
import { createRuntimeGateway } from './runtime/gateway-runtime.js';
import { createSessionDeletionRuntime } from './runtime/session-deletion-runtime.js';
import { createMessageRuntime } from './runtime/message-runtime.js';
import { createTelegramRuntime } from './runtime/telegram-runtime.js';
import type { CreateAppOptions } from './runtime/types.js';
import { SessionForks } from './modules/sessions/forks.js';
import { SkillInheritance } from './infra/skills/inheritance.js';
import { Store } from './store.js';
import { getPlatformCapabilities } from './infra/platform/capabilities.js';
import { shutdownTerminal } from './runtime/shutdown-terminal.js';
export async function createApp(options: CreateAppOptions) {
  const desktopPaired = Boolean(options.desktopPairing);
  const platformCaps = getPlatformCapabilities();
  const nativeExecution = !!options.nativeExecution && desktopPaired && platformCaps.os !== 'other';
  let shuttingDown = false;
  const isShuttingDown = () => shuttingDown;
  const store = new Store(options.data);
  store.recover();
  const messageQueue = new MessageQueue(store);
  const mcpSessions = new McpSessions();
  const commitAnalyses = new CommitAnalysisSessions();
  const operations = createSessionOperations(store.repos.sessionDeletion.contains);
  let scheduler: { wake(): void } | undefined;
  const wakeQueue = () => scheduler?.wake();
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
  const skills = createSkillScope({ agents, extensions, inheritance, nativeExecution });
  const schedulesRuntime = createSchedulesRuntime({
    store,
    agents,
    nativeExecution,
    sameSessionRunning: execution.sameSessionRunning,
    isShuttingDown,
  });
  const rtkSettings = new RtkSettings(store);
  const runner =
    options.runnerFactory?.(store, permissions, files) ??
    new AgentRunner(
      store,
      permissions,
      files,
      mcpSessions,
      browserAccess,
      verifyWorkspace,
      (id) => {
        if (hasPending(id)) wakeQueue();
      },
      options.rtkBinary
        ? { binary: options.rtkBinary, enabled: (id) => rtkSettings.enabled(id) }
        : undefined,
      schedulesRuntime.mcpHost,
    );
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
  const { createRun, queue, queueScheduler, readQueue } = createMessageRuntime({
    store,
    worktrees,
    files,
    agents,
    extensions,
    inheritance,
    skills,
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
  const deletion = createSessionDeletionRuntime({
    store,
    operations,
    files,
    terminals,
    forks,
    participants: [schedulesRuntime.deletionParticipant],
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
        inheritance,
        nativeExecution,
        desktopPaired,
        channelRoute: channels?.route,
        wakeQueue,
        isShuttingDown,
        rtkSettings,
        rtkBinary: options.rtkBinary,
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
      }),
    }),
    streams,
  );
  const terminalTransport = registerTerminalTransport(server, terminals, {
    validateUpgrade: (req) => validateTerminalUpgrade(server, req, isShuttingDown),
  });
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      shuttingDown = true;
      const networkClosed = stopListening();
      projectRoutes.cancelPicker();
      commitAnalyses.close();
      try {
        queueScheduler.detachRunnerEvents();
        const results = await Promise.allSettled([
          channels?.close(),
          deletion.close(),
          runner.shutdown(),
          gateway.dispose(),
          queueScheduler.waitForDrain(),
          scheduleScheduler.stop(),
          shutdownTerminal(terminals),
          terminalTransport.dispose(),
        ]);
        const failure = results.find((result) => result.status === 'rejected');
        if (failure?.status === 'rejected') throw failure.reason;
      } finally {
        await drainConnections();
        await networkClosed;
        await mcpSessions.shutdown();
        store.close();
      }
    })());
  function prepareDevelopmentRestart(): boolean {
    if (shuttingDown || hasWrites() || terminals.hasActiveProcesses()) return false;
    if (store.repos.runs.listActive().length || store.repos.messageQueue.listHeads().length)
      return false;
    shuttingDown = true;
    return true;
  }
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
  };
}
