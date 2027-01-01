/**
 * @file 装配工作台运行时的全部 HTTP 领域路由。
 * @implementation 装配会话时间线、本机路由、引擎、诊断投递和 Orca 插件市场，注入会话、工作树和插件状态。接入同一授权作用域的窗口资料与提问目录，为子代理服务注入项目根解析器与网关。
 * @updated 2027-01-02T02:12:00+08:00
 */
import { createDiagnosticRoutes } from './interop/diagnostic-handoff.js';
import { createInteropRoutes } from './interop/routes.js';
import { createSessionDeletionRoutes } from './sessions/deletion-routes.js';
import type {
  SessionDeletion,
  SessionOperations,
  SessionAttachments,
  createGetSessionSnapshot,
  SessionLifecycle,
  SessionForks,
} from '#server/modules/sessions/index.js';
import type { ServerResponse } from 'node:http';
import type { AgentProfiles } from '../infra/agent/profiles.js';
import type { FileRecords } from '../infra/attachments/artifacts.js';
import type { McpSessions } from '../infra/skills/extension-mcp.js';
import type { ProjectExtensions } from '../infra/skills/extensions.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { CommitAnalysisSessions, DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { EditorExtensionsHostServices } from '#server/modules/editor-extensions/index.js';
import type { LspManager } from '#server/modules/lsp/index.js';
import type { ProjectService } from '#server/modules/projects/index.js';
import { createRunQueries, type RunControls, type StartRun } from '#server/modules/runs/index.js';
import { createSideChats, createTranscriptService } from '#server/modules/sessions/index.js';
import type { ScheduleScheduler, ScheduleService } from '#server/modules/schedules/index.js';
import type { AdvisorService } from '#server/modules/advisors/index.js';
import type { SkillScope } from '#server/modules/skills/index.js';
import type { TerminalManager } from '#server/modules/terminal/index.js';
import type {
  ExternalPluginInstallerService,
  ExternalPluginWorkerHost,
  PluginLifecycleService,
  PluginStorageService,
} from '#server/modules/plugins/index.js';
import type { PermissionService } from '../infra/agent/permissions.js';
import type { SkillInheritance } from '../infra/skills/inheritance.js';
import { readSkillToolBindings, saveSkillToolBindings } from '../infra/skills/tool-bindings.js';
import type { Store } from '../store.js';
import { createDiagnosticHandoff, type QueueActions } from '#server/modules/message-queue/index.js';
import { createAdvisorRoutes } from './advisors/routes.js';
import { createAgentRoutes } from './agents/routes.js';
import { createBootstrapRoutes } from './bootstrap/routes.js';
import { createEventRoutes } from './events/routes.js';
import { createExtensionRoutes } from './extensions/routes.js';
import { createArtifactRoutes } from './files/artifact-routes.js';
import { createToolOutputRoutes } from './files/tool-output-routes.js';
import { createGitRoutes } from './git/routes.js';
import { createEditorExtensionsRoutes } from './editor-extensions/routes.js';
import { createAstRulesRoutes } from './ast-rules/routes.js';
import { createAstFixRoutes } from './code-actions/ast-fix-routes.js';
import { createLspRoutes } from './lsp/routes.js';
import { createPermissionRoutes } from './permissions/routes.js';
import { createPluginRoutes } from './plugins/routes.js';
import { listHiddenSessionIds } from '#server/infra/store/scope-providers.js';
import { createMemoryRoutes } from './memory/routes.js';
import { createRunRoutes } from './runs/routes.js';
import { AppError } from '#shared/errors.js';
import { resolveEffectiveModelRoute } from '#server/modules/providers/index.js';
import { generateScheduleScriptDraft } from '#server/modules/schedules/index.js';
import { createScheduleRoutes } from './schedules/routes.js';
import { createScheduleTriggerRoutes } from './schedules/trigger-routes.js';
import { createAttachmentRoutes } from './sessions/attachment-routes.js';
import { createSessionCommandRoutes } from './sessions/command-routes.js';
import { createSessionMessageRoutes } from './sessions/message-routes.js';
import { createTranscriptRoutes } from './sessions/transcript.js';
import { createSessionRoutes } from './sessions/routes.js';
import { createSideChatRoutes } from './sessions/side-chat-routes.js';
import { createTaskPlanningRoutes } from './settings/task-planning.js';
import {
  createGitCommitReviewsService,
  readWorktreeRootSettings,
  updateWorktreeRootSettings,
} from '#server/modules/git/index.js';
import { createSettingsRoutes } from './settings/routes.js';
import { createSkillRoutes } from './skills/routes.js';
import { createTerminalRoutes } from './terminal/routes.js';
import { createCloudSessionRoutes } from './cloud-sessions/routes.js';
import { createTextEnhancementRoutes } from './text-enhancement-routes.js';
import { createVoiceRoutes } from './voice-routes.js';
import { getPlatformCapabilities } from '#server/infra/platform/capabilities.js';
import type { RouteHandler } from './types.js';
export function buildRuntimeRoutes(deps: {
  interop: Parameters<typeof createInteropRoutes>[0];
  memory: Parameters<typeof createMemoryRoutes>[0]['memory'];
  store: Store;
  projects: ProjectService;
  projectRoute: RouteHandler;
  lsp: LspManager & EditorExtensionsHostServices;
  gateway: GatewayService;
  csrfToken: string;
  streams: Set<ServerResponse>;
  terminals: TerminalManager;
  skills: SkillScope;
  advisors: AdvisorService;
  inheritance: SkillInheritance;
  nativeExecution: boolean;
  desktopPaired: boolean;
  channelRoute?: RouteHandler;
  ticketRoute?: RouteHandler;
  branchOrchestrationRoute: RouteHandler;
  wakeQueue(): void;
  isShuttingDown(): boolean;
  agents: AgentProfiles;
  extensions: ProjectExtensions;
  mcpSessions: McpSessions;
  publicSourceFetch: Parameters<typeof createExtensionRoutes>[0]['publicSourceFetch'];
  worktrees: DevelopmentWorktrees;
  commitAnalyses: CommitAnalysisSessions;
  lifecycle: SessionLifecycle;
  deletion: SessionDeletion;
  snapshot: ReturnType<typeof createGetSessionSnapshot>;
  forks: SessionForks;
  createRun: StartRun;
  operations: SessionOperations;
  queue: QueueActions;
  files: FileRecords;
  attachments: SessionAttachments;
  schedules: ScheduleService;
  scheduleScheduler: ScheduleScheduler;
  runControls: RunControls;
  permissions: PermissionService;
  pluginLifecycle: PluginLifecycleService;
  pluginStorage: PluginStorageService;
  externalPluginInstaller: ExternalPluginInstallerService;
  externalPluginWorkerHost?: ExternalPluginWorkerHost;
}): RouteHandler[] {
  const { store, files, createRun, queue } = deps;
  const desktopNative = deps.desktopPaired && getPlatformCapabilities().os !== 'other';
  const resolveProjectRoot = (projectId: string): string | null => {
    try {
      return store.get('projects', projectId).path;
    } catch {
      return null;
    }
  };
  return [
    createInteropRoutes(deps.interop),
    createDiagnosticRoutes(createDiagnosticHandoff(deps)),
    createScheduleTriggerRoutes(deps.schedules, deps.scheduleScheduler),
    createTerminalRoutes(deps.terminals, (id) => store.sideChats.get(id)?.promoted === false, {
      isPluginEnabled: (pluginId, projectId) => deps.pluginLifecycle.isEnabled(pluginId, projectId),
      sessionProjectId: (sessionId) => store.get('sessions', sessionId)?.projectId,
      projectRootFor: resolveProjectRoot,
    }),
    createCloudSessionRoutes({ requireProject: (projectId) => store.get('projects', projectId) }),
    deps.branchOrchestrationRoute,
    createTextEnhancementRoutes(deps.gateway),
    createVoiceRoutes(store),
    createBootstrapRoutes({
      store,
      projects: deps.projects,
      gateway: deps.gateway,
      csrfToken: deps.csrfToken,
      sideChatEnabled: desktopNative,
      terminals: deps.terminals,
      getHiddenSessionIds: () => listHiddenSessionIds(store),
      countTicketsNeedingAttention: () => store.repos.tickets.countNeedsAttention(),
      plugins: store.repos.plugins,
    }),
    createPluginRoutes({
      dataDir: store.directory,
      lifecycle: deps.pluginLifecycle,
      storage: deps.pluginStorage,
      installer: deps.externalPluginInstaller,
      workerHost: deps.externalPluginWorkerHost,
      isShuttingDown: deps.isShuttingDown,
    }),
    createEventRoutes(store, deps.streams),
    createSkillRoutes({
      store,
      skills: deps.skills,
      inheritance: deps.inheritance,
      nativeExecution: deps.nativeExecution,
      wakeQueue: deps.wakeQueue,
    }),
    createTaskPlanningRoutes(
      {
        preferences: store.repos.taskPlanning,
        transaction: (fn) => store.transaction(fn),
      },
      deps.isShuttingDown,
    ),
    createSettingsRoutes({
      gateway: deps.gateway,
      isShuttingDown: deps.isShuttingDown,
      workspaceLayout: store.workspaceLayout,
      isHiddenSideChat: (id) => store.sideChats.isHidden(id),
      gitMultiCommitPreferences: store.gitMultiCommitPreferences,
      shortcutPreferences: store.shortcutPreferences,
      quickActionPreferences: store.quickActionPreferences,
      worktreeRoot: {
        read: () => readWorktreeRootSettings(store),
        save: (raw) => updateWorktreeRootSettings(store, raw),
      },
    }),
    createAdvisorRoutes(store, deps.advisors),
    createAgentRoutes(deps.agents, resolveProjectRoot, deps.gateway, store),
    createExtensionRoutes({
      extensions: deps.extensions,
      mcpSessions: deps.mcpSessions,
      getProject: (id) => store.get('projects', id),
      githubPublicAuth: store.githubPublicAuth,
      publicSourceFetch: deps.publicSourceFetch,
      skillToolBindings: {
        read: (projectId, skillId) => readSkillToolBindings(store, projectId, skillId),
        save: (projectId, skillId, input) =>
          saveSkillToolBindings(store, projectId, skillId, input),
      },
    }),
    createGitRoutes({
      store,
      commitReviews: createGitCommitReviewsService(store.repos.gitCommitReviews),
      worktrees: deps.worktrees,
      commitAnalyses: deps.commitAnalyses,
      gateway: deps.gateway,
      desktopPaired: deps.desktopPaired,
      streams: deps.streams,
      isShuttingDown: deps.isShuttingDown,
    }),
    ...(deps.lsp.editorExtensions
      ? [
          createEditorExtensionsRoutes({
            service: deps.lsp.editorExtensions,
            snippets: deps.lsp.snippets,
            isShuttingDown: deps.isShuttingDown,
          }),
        ]
      : []),
    createAstRulesRoutes({
      resolveProjectRoot,
      isShuttingDown: deps.isShuttingDown,
      preferences: store.repos.astRulePreferences,
    }),
    createAstFixRoutes({
      resolveProjectRoot,
      isShuttingDown: deps.isShuttingDown,
      resolveModelConfig: () => {
        const defaults = deps.gateway.effectiveConfig();
        const resolved = resolveEffectiveModelRoute(defaults, {
          magpieOrigin: deps.gateway.magpie,
        });
        return resolved.ok ? resolved.config : undefined;
      },
      checkVirtualTsErrors: async ({
        projectId,
        filePath,
        virtualPath,
        candidateContent,
        signal,
      }) => {
        if (!deps.lsp.checkVirtualDocumentDiagnostics) return [];
        const [baseline, virtualDiags] = await Promise.all([
          deps.lsp
            .getDiagnostics(projectId, {
              path: filePath,
              severity: 'error',
              waitMs: 500,
              signal,
            })
            .catch(() => null),
          deps.lsp.checkVirtualDocumentDiagnostics(projectId, {
            filePath,
            virtualPath,
            content: candidateContent,
            waitMs: 2_000,
            signal,
          }),
        ]);
        const isTsError = (d: { severity: string; serverId?: string; source?: string }) =>
          d.severity === 'error' &&
          (!d.serverId || d.serverId === 'typescript' || d.source === 'typescript');
        const baselineCounts = new Map<string, number>();
        for (const d of baseline?.diagnostics ?? []) {
          if (!isTsError(d)) continue;
          const key = `${d.code ?? ''}:${d.message}`;
          baselineCounts.set(key, (baselineCounts.get(key) ?? 0) + 1);
        }
        const addedErrors: string[] = [];
        for (const d of virtualDiags) {
          if (!isTsError(d)) continue;
          const key = `${d.code ?? ''}:${d.message}`;
          const remaining = baselineCounts.get(key) ?? 0;
          if (remaining > 0) {
            baselineCounts.set(key, remaining - 1);
          } else {
            addedErrors.push(`${d.code ? `${d.code}: ` : ''}${d.message}`);
          }
        }
        return addedErrors;
      },
    }),
    createLspRoutes({
      lsp: deps.lsp,
      resolveProjectRoot,
      isShuttingDown: deps.isShuttingDown,
      ...(deps.lsp.editorExtensions ? { editorExtensions: deps.lsp.editorExtensions } : {}),
    }),
    createMemoryRoutes(deps, resolveProjectRoot),
    deps.projectRoute,
    createSessionDeletionRoutes(deps.deletion, desktopNative),
    ...(desktopNative ? [createSideChatRoutes(createSideChats(deps))] : []),
    createTranscriptRoutes(
      createTranscriptService(store, files, deps.permissions),
      deps.snapshot,
      deps.worktrees,
    ),
    createSessionRoutes({
      store,
      lifecycle: deps.lifecycle,
      snapshot: deps.snapshot,
      forks: deps.forks,
      worktrees: deps.worktrees,
      messages: createSessionMessageRoutes({ store, createRun, queue, desktopPlan: desktopNative }),
      commands: createSessionCommandRoutes({ store, createRun, desktopPlan: desktopNative }),
      attachments: createAttachmentRoutes({
        directory: store.directory,
        files,
        attachments: deps.attachments,
      }),
    }),
    createScheduleRoutes(deps.schedules, deps.scheduleScheduler, {
      generateScriptDraft: async (input, signal) => {
        const project = store.get('projects', input.projectId);
        const defaults = deps.gateway.effectiveConfig();
        const resolved = resolveEffectiveModelRoute(
          input.model ? { ...defaults, model: input.model } : defaults,
          { magpieOrigin: deps.gateway.magpie },
        );
        if (!resolved.ok) {
          const message = '当前工作台未配置可用模型，无法生成脚本草稿。';
          throw new AppError('MODEL_UNAVAILABLE', message, 400);
        }
        return generateScheduleScriptDraft(resolved.config, 'zh-CN', project, input, signal);
      },
    }),
    ...(deps.channelRoute ? [deps.channelRoute] : []),
    ...(deps.ticketRoute ? [deps.ticketRoute] : []),
    createRunRoutes(store, deps.runControls, createRunQueries(store.repos)),
    createToolOutputRoutes(store, files),
    createPermissionRoutes(store, deps.permissions),
    createArtifactRoutes(store, files),
  ];
}
