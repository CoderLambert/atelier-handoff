/**
 * @file 提供创建运行前的附件校验与入队消息构造辅助函数。
 * @implementation 验证请求并在持久队列意图中保存服务端点名快照，不信任客户端指定的身份。
 * @updated 2027-01-02T00:57:40+08:00
 */
import { codexPreferencesSchema } from '#shared/sessions/interop/codex.js';
import type { ChannelQueueRoute } from '#shared/channels/channels.js';
import { resolveConsumerRunScope } from '#server/infra/store/consumer-scope.js';
import { requireScheduleDispatch } from '../schedule-dispatch.js';
import type { RunScope } from '#shared/run/scope.js';
import {
  AppError,
  permissionTierToExecutionFields,
  type ModelCapabilities,
  type Run,
  type SendSessionMessageResult,
  type Session,
} from '#shared/types.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import { assertSubagentBindings } from '#server/modules/subagents/index.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import { resolveEffectiveModelRoute } from '#server/modules/providers/index.js';
import { codexInput } from '../engines/router/admission.js';
import type { ScheduleDispatch, SessionMessageInput } from '../message-input.js';
import type { CreateRunCommand, CreateRunOptions, InsertionMode } from './types.js';

// 手写点名可以与选择器混用；逐项核验，不能用同名后项覆盖较早的选择。
export function assertSubagentSelections(
  selections: SessionMessageInput['subagentSelections'],
  bindings: Run['subagentBindings'],
) {
  if (!selections?.length) return;
  const current = new Map(bindings?.map((item) => [item.slug, item]));
  for (const selected of selections) {
    const binding = current.get(selected.slug);
    assertSubagentBindings([selected], binding ? [binding] : []);
  }
}

export async function validateRunAttachments({
  store,
  sessionId,
  attachmentIds,
  discussion,
  model,
  selectedConfig,
  resolveModelCapabilities,
}: {
  store: CreateRunOptions['store'];
  sessionId: string;
  attachmentIds: readonly string[];
  discussion: boolean;
  model: string;
  selectedConfig: Run['config'];
  resolveModelCapabilities: (
    modelId: string,
    config?: Pick<
      ReturnType<GatewayService['effectiveConfig']>,
      'gateway' | 'managedGateway' | 'magpieEnabled' | 'model'
    >,
  ) => ModelCapabilities | Promise<ModelCapabilities>;
}): Promise<void> {
  if (!attachmentIds.length) return;
  let hasImageAttachment = false;
  for (const id of attachmentIds) {
    const attachment = store.get('attachments', id);
    if (attachment.sessionId !== sessionId || attachment.removed)
      throw new AppError('CONTEXT_DENIED', '附件不属于当前会话或已移除。', 403);
    if (attachment.mime === 'image/png' || attachment.mime === 'image/jpeg')
      hasImageAttachment = true;
    else if (discussion)
      throw new AppError('SIDE_CHAT_IMAGE_ONLY', '讨论模式只接受图片附件。', 400);
  }
  if (hasImageAttachment) {
    const caps = await resolveModelCapabilities(model, selectedConfig);
    if (caps.imageInput === false) {
      throw new AppError(
        'MODEL_IMAGE_INPUT_UNSUPPORTED',
        '当前所选模型不支持图片输入，请移除图片附件或切换支持视觉的模型。',
        400,
      );
    }
  }
}

export function enqueueDeferredRunMessage({
  store,
  messageQueue,
  insertionAction,
  sessionId,
  latest,
  key,
  bodyHash,
  request,
  model,
  plannedScope,
  subagentBindings,
  plannedSkills,
  runScope,
  workspaceFreeToolPolicy,
  scheduleDispatch,
  executor,
  usedExtensions,
  skillScope,
  sideChatRouteKey,
  channelRoute,
  livePlan,
  command,
  accepted,
  acceptPlanInput,
}: {
  store: CreateRunOptions['store'];
  messageQueue: CreateRunOptions['messageQueue'];
  insertionAction: CreateRunOptions['insertionAction'];
  sessionId: string;
  latest: Session;
  key: string;
  bodyHash: string;
  request: SessionMessageInput;
  model: string;
  plannedScope: Run['inputScope'];
  subagentBindings?: Run['subagentBindings'];
  plannedSkills: readonly { id: string }[];
  runScope: RunScope;
  workspaceFreeToolPolicy?: Run['workspaceFreeToolPolicy'];
  scheduleDispatch?: ScheduleDispatch;
  executor: Run['executor'];
  usedExtensions?: Run['extensions'];
  skillScope?: string;
  sideChatRouteKey?: string;
  channelRoute?: ChannelQueueRoute;
  livePlan: boolean;
  command?: CreateRunCommand;
  accepted(latest: Session): void;
  acceptPlanInput(latest: Session): void;
}): SendSessionMessageResult {
  if (
    livePlan ||
    command ||
    (!channelRoute?.sourceId &&
      store.repos.runs.findActiveBySession(sessionId)?.purpose === 'plan-proposal')
  )
    throw new AppError('SESSION_COMMAND_BUSY', '请等待当前任务和队列结束。', 409);
  for (const id of request.attachmentIds) {
    const attachment = store.get('attachments', id);
    if (attachment.sessionId !== sessionId || attachment.removed)
      throw new AppError('CONTEXT_DENIED', '附件状态已变化，请重新选择。', 409);
  }
  if (channelRoute?.sourceId && store.repos.telegram.countQueued(sessionId) >= 20)
    throw new AppError('TELEGRAM_QUEUE_FULL', 'Telegram queue is full.', 409);
  const queuedMessage = messageQueue.enqueue(
    sessionId,
    key,
    bodyHash,
    {
      ...codexPreferencesSchema.parse(request),
      text: request.text,
      ...(usedExtensions?.length ? { extensions: usedExtensions } : {}),
    },
    {
      request,
      model,
      scope: plannedScope,
      subagentBindings,
      runScope,
      workspaceFreeToolPolicy,
      scheduleDispatch,
      executor,
      skillScope,
      skillIds: plannedSkills.map(({ id }) => id),
      ...(sideChatRouteKey ? { sideChatRouteKey } : {}),
      ...(channelRoute ? { channelRoute } : {}),
    },
    channelRoute?.sourceId
      ? store.repos.telegram.findById(channelRoute.sourceId)?.batchPause
      : undefined,
  );
  if (
    channelRoute?.sourceId &&
    store.repos.telegram.setAdmission(channelRoute.sourceId, 'queued', queuedMessage.id) !== 1
  )
    throw new AppError('TELEGRAM_RECEIPT_CHANGED', 'Telegram admission changed.', 409, true);
  accepted(latest);
  acceptPlanInput(latest);
  const candidate = store.repos.runs.findActiveBySession(sessionId);
  const active =
    candidate && ['running', 'awaiting_permission'].includes(candidate.status)
      ? candidate
      : undefined;
  const pendingItem = active && messageQueue.pending(sessionId, queuedMessage.id);
  const insertion: InsertionMode | undefined =
    pendingItem && active ? insertionAction(pendingItem, active) : undefined;
  return { queuedMessage: { ...queuedMessage, ...(insertion && { insertion }) } };
}

export function assertWorkspaceFreeRequest(
  input: SessionMessageInput,
  command: CreateRunCommand | undefined,
  scheduleDispatch: ScheduleDispatch | undefined,
  agentRevisionId: string | null | undefined,
): void {
  if (
    input.mode !== 'readonly' ||
    input.executionPreference === 'native-v1' ||
    Boolean(input.approvalMode) ||
    input.contextPaths.length ||
    input.attachmentIds.length ||
    input.extensionSelections.length ||
    input.slashSelectionId !== undefined ||
    input.purpose ||
    command ||
    scheduleDispatch ||
    agentRevisionId
  ) {
    throw new AppError(
      'WORKSPACE_FREE_READONLY',
      '无项目运行仅支持只读文字，不开放项目文件、扩展或写操作。',
      403,
    );
  }
}

export function assertRunExecutionConstraints({
  request,
  retryOf,
  sessionStatus,
  reviewScope,
  hasIntentScope,
  hasScheduleDispatch,
  hasChannelRoute,
  validateReview,
  queueScopeChangedCode,
}: {
  request: SessionMessageInput;
  retryOf: string | null;
  sessionStatus: Session['status'];
  reviewScope: boolean;
  hasIntentScope: boolean;
  hasScheduleDispatch: boolean;
  hasChannelRoute: boolean;
  validateReview(): void;
  queueScopeChangedCode: string;
}): void {
  if (reviewScope) {
    validateReview();
    if (!hasIntentScope || hasScheduleDispatch || hasChannelRoute)
      throw new AppError(queueScopeChangedCode, '此排队请求无法重新授权，请撤回后重新发送。', 409);
  }
  if (request.approvalMode && (request.mode !== 'edit' || retryOf))
    throw new AppError('AUTOMATION_MODE_INVALID', '全工具自动化需要本轮受控修改权限。', 400);
  if (request.maxSearchChargeFen !== undefined && request.approvalMode !== 'automatic')
    throw new AppError('AUTOMATION_BUDGET_INVALID', '费用上限适用于本轮全工具自动化。', 400);
  if (sessionStatus !== 'active') throw new AppError('SESSION_ARCHIVED', '请先恢复归档会话。', 409);
}

export function resolveRunModelRoute({
  gateway,
  defaults,
  model,
  effort,
}: {
  gateway: Pick<GatewayService, 'magpie' | 'requireMagpieEnabled'>;
  defaults: ReturnType<GatewayService['effectiveConfig']>;
  model: string;
  effort: Run['config']['effort'];
}) {
  const resolvedRoute = resolveEffectiveModelRoute(defaults, {
    model,
    effort,
    magpieOrigin: gateway.magpie,
  });
  if (!resolvedRoute.ok) {
    if (resolvedRoute.code === 'MAGPIE_DISABLED') gateway.requireMagpieEnabled();
    throw new AppError(resolvedRoute.code, resolvedRoute.message, resolvedRoute.status);
  }
  return resolvedRoute;
}

export function computeRunBodyHash({
  input,
  targetProjectId,
  retryOf,
  agentRevisionId,
  existingHash,
}: {
  input: SessionMessageInput;
  targetProjectId?: string | null;
  retryOf: string | null;
  agentRevisionId?: string | null;
  existingHash?: string;
}): string {
  if (existingHash !== undefined) return existingHash;
  const {
    extensionSelections: selected,
    expectedPlanModeVersion: _version,
    ...requestBase
  } = input;
  return fingerprint(
    JSON.stringify({
      ...requestBase,
      ...(targetProjectId !== undefined ? { targetProjectId } : {}),
      ...(selected.length ? { extensionSelections: selected } : {}),
      retryOf,
      ...(agentRevisionId ? { agentRevisionId } : {}),
    }),
  );
}

export async function resolveRunWorkspacePath({
  project,
  discussion,
  worktrees,
  session,
  runScope,
  canDeferLease,
}: {
  project: { path: string } | null;
  discussion: boolean;
  worktrees: Pick<CreateRunOptions['worktrees'], 'resolveSession' | 'directory'>;
  session: Session;
  runScope: RunScope;
  canDeferLease: boolean;
}): Promise<{ workspacePath: string | null; leaseBusy: boolean }> {
  if (!project) return { workspacePath: null, leaseBusy: false };
  if (discussion) return { workspacePath: project.path, leaseBusy: false };
  try {
    return {
      workspacePath: await worktrees.resolveSession(session, runScope),
      leaseBusy: false,
    };
  } catch (error) {
    if (!canDeferLease || !(error instanceof AppError) || error.code !== 'GIT_DIRECTORY_BUSY')
      throw error;
    return {
      workspacePath: worktrees.directory(session, runScope),
      leaseBusy: true,
    };
  }
}

export function normalizeRunInput(
  store: CreateRunOptions['store'],
  sessionId: string,
  parsed: SessionMessageInput,
  scheduleDispatch?: ScheduleDispatch,
  command?: CreateRunCommand,
) {
  const rawInput = codexInput(store.repos.interop, sessionId, parsed);
  const input = rawInput.permissionTier
    ? { ...rawInput, ...permissionTierToExecutionFields(rawInput.permissionTier) }
    : rawInput;
  if (
    Boolean(input.scheduleMeta) !== Boolean(scheduleDispatch) ||
    (scheduleDispatch && input.scheduleMeta?.taskId !== scheduleDispatch.taskId)
  )
    throw new AppError('SCHEDULE_META_RESERVED', '普通消息不能指定计划任务信息。', 400);
  const expectedPurpose =
    command?.kind === 'plan'
      ? 'plan-proposal'
      : command?.kind === 'compact'
        ? 'compact'
        : undefined;
  if (input.purpose !== expectedPurpose)
    throw new AppError('SESSION_COMMAND_REQUIRED', '请通过会话命令启动规划或压缩。', 400);
  return input;
}

export function readRunReceipt(
  store: CreateRunOptions['store'],
  messageQueue: CreateRunOptions['messageQueue'],
  key: string,
  bodyHash: string,
  pending: boolean,
): SendSessionMessageResult | undefined {
  const previous = store.runReceipts.find(key);
  if (previous) {
    if (previous.bodyHash !== bodyHash)
      throw new AppError('IDEMPOTENCY_CONFLICT', '同一请求编号不能用于不同内容。', 409);
    return { run: store.get('runs', previous.runId) };
  }
  const item = pending ? undefined : messageQueue.receipt(key, bodyHash);
  return item ? { queuedMessage: item } : undefined;
}

export function bindConsumerScope(
  store: CreateRunOptions['store'],
  sessionId: string,
  expected: RunScope | undefined,
  targetProjectId: string | null | undefined,
  scheduleDispatch: ScheduleDispatch | undefined,
  validateChannelRoute: (() => { projectId: string | null }) | undefined,
) {
  return function currentScope(acceptedRunId?: string): RunScope {
    const route = validateChannelRoute?.();
    const task =
      scheduleDispatch &&
      requireScheduleDispatch(store, scheduleDispatch, sessionId, acceptedRunId);
    const explicit = route
      ? route.projectId
      : task
        ? task.projectId
        : expected
          ? expected.kind === 'workspace'
            ? expected.projectId
            : null
          : targetProjectId;
    return resolveConsumerRunScope(store, sessionId, explicit);
  };
}
