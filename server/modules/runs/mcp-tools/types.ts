/**
 * @file 定义运行 MCP 工具宿主与注册器共享契约。
 * @implementation 运行器绑定团队、等待协调及协作端口，向注册和发现模块提供可信执行上下文。
 * @updated 2027-01-02T16:10:00+08:00
 */
import type { CollaborationTools, BindCollaboration } from '../collaboration/types.js';
import type { TeamToolHost } from './team-types.js';
import type { ToolExecutionContext } from '../capabilities/contract/types.js';
import type { SnippetService } from '#server/modules/editor-extensions/index.js';
import type { LspManager } from '#server/modules/lsp/index.js';
import type {
  ExternalPluginWorkerHost,
  PluginLifecycleService,
  PluginStorageService,
} from '#server/modules/plugins/index.js';
import type { AsyncLocalStorage } from 'node:async_hooks';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import type { z } from 'zod';
import type { RunScope } from '#shared/run/scope.js';
import type { ScriptRunResult } from '#server/infra/platform/script-runner.js';
import type {
  QuickCommandPrepareRunResponse,
  QuickCommandShellKind,
  TerminalQuickCommandWithBody,
} from '#shared/terminal/quick-commands.js';
import type {
  AgentTerminalListItem,
  TerminalInputOptions,
  TerminalInputResult,
  TerminalSnapshotOptions,
  TerminalSnapshotResult,
} from '#shared/terminal/agent.js';
import type {
  AgentCapability,
  Extension,
  Run,
  SkillToolBinding,
  Step,
  ToolCall,
} from '#shared/types.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import type { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import type { McpSessions } from '#server/infra/skills/extension-mcp.js';
import type { RequestedOperation } from '#server/infra/agent/permissions.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import type { executeSkillPackage } from '#server/infra/skills/package-runtime.js';
import type { ActiveBranchWaveSummaryResponse } from '#shared/branch-orchestration/index.js';
import type { CreateTicketInput, Ticket, TicketDetail } from '#shared/tickets/types.js';
import type {
  CreateScheduledTaskInput,
  ScheduleCreatedBy,
  ScheduledTask,
  ScheduledTaskRun,
  UpdateScheduledTaskInput,
} from '#shared/schedules.js';

export interface ScheduleToolTriggerOptions {
  triggerKind: 'manual' | 'agent' | 'webhook' | 'script';
  projectId?: string;
  input?: string;
  idempotencyKey?: string;
  triggerSource?: string;
  allowPaused?: boolean;
  chainDepth?: number;
  visitedTaskIds?: readonly string[];
}

export interface ScheduleToolTriggerResult {
  run: ScheduledTaskRun;
  deduplicated: boolean;
}

export interface ScheduleToolService {
  list(options?: {
    projectId?: string;
    status?: ScheduledTask['status'];
    executorKind?: ScheduledTask['executorKind'];
    includeDeleted?: boolean;
  }): ScheduledTask[];
  get(id: string): ScheduledTask;
  resolve(idOrSlug: string, projectId?: string): ScheduledTask;
  getRun(runId: string): ScheduledTaskRun;
  create(
    input: CreateScheduledTaskInput,
    actor?: { createdBy: ScheduleCreatedBy; createdSessionId?: string | null },
  ): ScheduledTask;
  update(id: string, patch: UpdateScheduledTaskInput): ScheduledTask;
  remove(id: string): void;
  trigger(
    idOrSlug: string,
    options: ScheduleToolTriggerOptions,
  ): Promise<ScheduleToolTriggerResult>;
}

export interface QuickCommandToolService {
  hasAiCallableCustomCommandsSync(projectRoot?: string | null): boolean;
  listAiCallable(projectRoot?: string | null): Promise<TerminalQuickCommandWithBody[]>;
  prepareRun(options: {
    readonly id: string;
    readonly projectRoot?: string | null;
    readonly params?: Readonly<Record<string, string>>;
    readonly shellKind?: QuickCommandShellKind;
  }): Promise<QuickCommandPrepareRunResponse>;
  executeBackground(options: {
    readonly id: string;
    readonly projectRoot: string;
    readonly params?: Readonly<Record<string, string>>;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  }): Promise<ScriptRunResult>;
  verifyPreparedScript(options: {
    readonly projectRoot?: string | null;
    readonly scope: 'project' | 'global';
    readonly scriptPath: string;
    readonly expectedBody: string;
  }): Promise<void>;
  executePreparedBackground(options: {
    readonly projectRoot: string;
    readonly commandLine: string;
    readonly cwd?: string | null;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly verifyScript?: {
      readonly scope: 'project' | 'global';
      readonly scriptPath: string;
      readonly expectedBody: string;
    };
  }): Promise<ScriptRunResult>;
}

export interface TerminalToolService {
  listForAgent(sessionId: string): AgentTerminalListItem[];
  snapshot(
    sessionId: string,
    terminalId: string,
    options?: TerminalSnapshotOptions,
  ): Promise<TerminalSnapshotResult>;
  sendInput(
    sessionId: string,
    terminalId: string,
    options: TerminalInputOptions,
  ): Promise<TerminalInputResult>;
}

export interface TicketToolService {
  isTicketSession(sessionId: string): boolean;
  list(options: { projectId: string; includeCanceled?: boolean }): Ticket[];
  create(input: CreateTicketInput): Promise<TicketDetail>;
}

export interface BranchOrchestrationToolService {
  hasActiveWaves(projectId: string): boolean;
  getActiveSummary(projectId: string): ActiveBranchWaveSummaryResponse;
  refreshStatus(
    projectId: string,
    waveId?: string,
  ): Promise<{ refreshed: boolean; cooldownRemainingSec: number }>;
  sendTaskFollowUp(
    projectId: string,
    waveId: string,
    taskId: string,
    input: { prompt: string },
    signal?: AbortSignal,
  ): Promise<{ taskId: string; status: string; turnCount: number; maxTurns: number }>;
  verifyTask(
    projectId: string,
    waveId: string,
    taskId: string,
    input?: { fetchRemote?: boolean; autoFeedbackOnFailure?: boolean },
    signal?: AbortSignal,
  ): Promise<{ taskId: string; status: string; passed: boolean; summary: string }>;
  closeTask(
    projectId: string,
    waveId: string,
    taskId: string,
    input?: { reason?: string },
  ): { taskId: string; status: string };
  reopenTask(projectId: string, waveId: string, taskId: string): { taskId: string; status: string };
}

// Registrars only use a handle's name when filtering or looking up an earlier declaration.
export type McpTools = { readonly name: string }[];
export type ParseMcpInput = (input: Record<string, unknown>) => Record<string, unknown>;

export interface CustomToolExtras {
  annotations?: ToolAnnotations;
  alwaysLoad?: boolean;
  searchHint?: string;
}

export type CustomToolRegistrar = <S extends z.ZodRawShape>(
  name: string,
  description: string,
  schema: S,
  handler: (
    args: z.infer<z.ZodObject<S>>,
    id: string,
    sdkPromptId?: string,
    context?: ToolExecutionContext,
  ) => Promise<unknown>,
  extras?: CustomToolExtras,
  metadata?: Pick<ToolDescriptor, 'source' | 'revision' | 'access'> & {
    publicDescription?: string;
  },
) => McpTools[number];

export interface RunMcpToolHost {
  collaboration?: CollaborationTools;
  team?: TeamToolHost;
  teamWaits?: Pick<
    import('../sdk/task-coordinator.js').SdkTaskCoordinator,
    'trackTeamWait' | 'teamWaitSignal'
  >;
  run: Run;
  projectId: string | null;
  runScope?: RunScope;
  listProjectNames?: () => Map<string, string>;
  workingDirectory: string;
  native: boolean;
  deferredToolLoading?: boolean;
  automaticApproval: boolean | (() => boolean);
  getCurrentRun?: () => Run;
  allowed(capability: AgentCapability): boolean;
  verifyCurrent(): void;
  verifyDispatch(): Promise<void>;
  signal: AbortSignal;
  toolSignal(): AbortSignal;
  branchSignal(subagentId: string): AbortSignal | undefined;
  toolContext: Pick<AsyncLocalStorage<AbortSignal>, 'run'>;
  toolWork: Pick<Map<Promise<unknown>, string | undefined>, 'set' | 'delete'>;
  commands?: Pick<Set<Promise<unknown>>, 'add' | 'delete'>;
  sendInsertion(): void;
  claimTool(
    ticket: unknown,
    name: string,
    args: Record<string, unknown>,
  ): { id: string; subagentId?: string; sdkPromptId?: string } | undefined;
  finishTool(id: string, ok: boolean, output: string): ToolCall | undefined;
  cleanError(error: unknown): string;
  pagedOutputIds: Set<string>;
  updatePlan(steps: Step[]): void;
  requestClarification(question: string, sdkPromptId?: string): string;
  getTool(id: string): ToolCall;
  listSessionUiTools?: () => ToolCall[];
  getExtension(id: string): Extension;
  event(type: string, payload: Record<string, unknown>): void;
  hasActiveUiClient?: () => boolean;
  isPluginEnabled?: (pluginId: string, projectId?: string | null) => boolean;
  pluginLifecycle?: PluginLifecycleService;
  pluginStorage?: PluginStorageService;
  pluginWorkerHost?: Pick<ExternalPluginWorkerHost, 'call'>;
  approve(operation: RequestedOperation, signal: AbortSignal): Promise<unknown>;
  writeProject<T>(effect: () => Promise<T>): Promise<T>;
  artifacts: Pick<FileRecords, 'publish' | 'publishScreenshot' | 'toolOutput'>;
  browserAccess?: Pick<DesktopBrowserAccess, 'signal' | 'verify'>;
  mcp: readonly EnabledMcp[];
  mcpSessions?: McpSessions;
  skillBindings: readonly {
    skill: Pick<NonNullable<Run['extensions']>[number], 'id' | 'name' | 'version'>;
    binding: SkillToolBinding;
  }[];
  readSkillBindings(skillId: string): SkillToolBinding[];
  weatherEnabled: boolean;
  packages: ReadonlyMap<string, RunSkill>;
  storage: string;
  executePackage(
    options: Omit<Parameters<typeof executeSkillPackage>[0], 'storage' | 'run' | 'files'>,
  ): Promise<unknown>;
  schedules?: ScheduleToolService;
  tickets?: TicketToolService;
  branchOrchestration?: BranchOrchestrationToolService;
  lsp?: LspManager;
  terminals?: TerminalToolService;
  quickCommands?: QuickCommandToolService;
  snippets?: SnippetService;
}

export interface ExternalMcpRegistration {
  server: EnabledMcp;
  entries: {
    selected: EnabledMcp['allowedTools'][number];
    definition: EnabledMcp['tools'][number];
    local: string;
    registered: McpTools[number];
  }[];
}

export interface ToolRegistration {
  custom: CustomToolRegistrar;
  path: z.ZodString;
  reason: z.ZodString;
  mcpTools: McpTools;
}

export type RunnerMcpServices = Pick<
  RunMcpToolHost,
  | 'tickets'
  | 'branchOrchestration'
  | 'pluginLifecycle'
  | 'pluginStorage'
  | 'pluginWorkerHost'
  | 'lsp'
  | 'terminals'
  | 'quickCommands'
  | 'snippets'
> & { collaboration?: BindCollaboration };
