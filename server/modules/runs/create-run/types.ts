/**
 * @file 定义创建会话运行的选项类型、调用参数与默认上下文窗口回退解析。
 * @implementation 定义运行准备依赖和会话命令，允许从项目 Profile 目录固定显式角色版本。
 * @updated 2027-01-02T00:57:40+08:00
 */
import type { ChannelQueueRoute } from '#shared/channels/channels.js';
import {
  parseProviderModelRef,
  resolveEffectiveContextWindow,
  type ModelCapabilities,
  type ResolvedContextWindow,
  type Run,
} from '#shared/types.js';
import type { Runner } from '../runner/agent-runner.js';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import type { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import type { ProjectExtensions } from '#server/infra/skills/extensions.js';
import type { SkillInheritance } from '#server/infra/skills/inheritance.js';
import type { Store } from '#server/store.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { AdvisorService } from '#server/modules/advisors/index.js';
import type { SkillScope } from '#server/modules/skills/index.js';
import type { MessageQueue, PendingSessionMessage } from '../message-queue.js';
import type { ScheduleDispatch } from '../message-input.js';

export type InsertionMode = 'live' | 'priority';

export interface CreateRunCommand {
  kind: 'plan' | 'implement-plan' | 'compact';
  accept?(workspacePath: string): void;
}

export interface CreateRunCallOptions {
  reviewScope?: boolean;
  desktopPlan?: boolean;
  channelRoute?: ChannelQueueRoute;
  targetProjectId?: string | null;
  scheduleDispatch?: ScheduleDispatch;
  validateDiagnostic?: () => void;
  validateChannelAdmission?: () => void;
  delegation?: { validate(): void; accept(run: Run): void };
  command?: CreateRunCommand;
}

export interface CreateRunOptions {
  store: Pick<
    Store,
    | 'get'
    | 'list'
    | 'update'
    | 'put'
    | 'event'
    | 'transaction'
    | 'gitWorktrees'
    | 'runReceipts'
    | 'sideChats'
    | 'repos'
  >;
  worktrees: Pick<DevelopmentWorktrees, 'directory' | 'resolveSession' | 'assertUnlocked'>;
  files: Pick<FileRecords, 'attachmentFile' | 'attachmentContent'>;
  agents: Pick<AgentProfiles, 'requireReady'> & Partial<Pick<AgentProfiles, 'list'>>;
  extensions: Pick<ProjectExtensions, 'get' | 'resolve'>;
  inheritance: Pick<SkillInheritance, 'snapshot'>;
  skills: SkillScope;
  advisors?: Pick<AdvisorService, 'resolveForRun'>;
  browserAccess: Pick<DesktopBrowserAccess, 'read'>;
  runner: Pick<Runner, 'start'>;
  gateway: Pick<
    GatewayService,
    'effectiveConfig' | 'connection' | 'magpie' | 'requireMagpieEnabled'
  >;
  messageQueue: Pick<
    MessageQueue,
    'receipt' | 'enqueue' | 'hasPending' | 'pending' | 'consume' | 'resume'
  >;
  nativeExecution: boolean;
  probeGateway: boolean;
  isShuttingDown(): boolean;
  isSessionDeleting(id: string): boolean;
  isSessionConfiguring?(id: string): boolean;
  sameSessionRunning(id: string): boolean;
  assertExecutionSlot(
    sessionId: string,
    path: string | null,
    source?: 'interactive' | 'restricted',
  ): void;
  insertionAction(item: PendingSessionMessage, run: Run): InsertionMode | undefined;
  queueChanged(sessionId: string): void;
  wakeQueue(): void;
  resolveModelCapabilities?: (
    modelId: string,
    config?: Pick<
      ReturnType<GatewayService['effectiveConfig']>,
      'gateway' | 'managedGateway' | 'magpieEnabled' | 'model'
    >,
  ) => ModelCapabilities | Promise<ModelCapabilities>;
  resolveContextWindow?: (
    modelId: string,
    config?: Pick<
      ReturnType<GatewayService['effectiveConfig']>,
      'gateway' | 'managedGateway' | 'magpieEnabled' | 'model'
    >,
  ) => ResolvedContextWindow | Promise<ResolvedContextWindow>;
}

export function fallbackResolveContextWindow(
  modelId: string,
  config?: Pick<ReturnType<GatewayService['effectiveConfig']>, 'providers'>,
): ResolvedContextWindow {
  const providers = (config?.providers ?? []).filter((entry) => entry.enabled);
  const ref = parseProviderModelRef(modelId, new Set(providers.map((entry) => entry.id)));
  const provider = ref ? providers.find((entry) => entry.id === ref.providerId) : undefined;
  const upstreamModelId = ref?.upstreamModelId ?? modelId;
  return resolveEffectiveContextWindow({
    modelId: upstreamModelId,
    configuredContextWindow: provider?.modelContextWindows?.[upstreamModelId],
  });
}
