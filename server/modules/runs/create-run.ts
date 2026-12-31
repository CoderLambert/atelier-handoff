/**
 * @file 接收消息并创建会话运行。
 * @implementation 受理普通点名和显式规划时固定身份，消费队列前复核；保持幂等回执与实际挂载分离。
 * @updated 2027-01-01T00:57:00+08:00
 */
import {
  prepareSubagentBindings,
  assertSubagentBindings,
} from '#server/modules/subagents/index.js';
import { randomUUID } from 'node:crypto';
import {
  isWorkspaceFreeScope,
  resolveRunScope,
  runScopeKey,
  type RunScope,
} from '#shared/run/scope.js';
import { requireChannelQueueRoute } from '#server/infra/store/channel-queue-route.js';
import {
  AppError,
  defaultModelCapabilities,
  permissionTierToExecutionFields,
  type SendSessionMessageResult,
  type Session,
} from '#shared/types.js';
import {
  hasQueueScopeError,
  queueScopeChanged,
  type PendingSessionMessage,
} from './message-queue.js';
import { gitError } from '#server/modules/git/index.js';
import { acceptedMessageChanges } from './accepted-message.js';
import { assertNativeExecution } from './execution-policy.js';
import { emptyMessageContext, loadMessageContext } from './load-message-context.js';
import { resolveConsumerRunScope } from '#server/infra/store/consumer-scope.js';
import { requireScheduleDispatch } from './schedule-dispatch.js';
import { queuedIntent, sessionMessageInput } from './message-input.js';
import { preparePlanInput } from './plan/input.js';
import { prepareRunScope } from './prepare-run-scope.js';
import { assertSideChatInput, prepareSideChatPolicy } from './side-chat/policy.js';
import {
  buildRunRecord,
  commitAcceptedRunTransaction,
  dispatchAcceptedRun,
} from './create-run/persist.js';
import {
  assertRunExecutionConstraints,
  assertSubagentSelections,
  assertWorkspaceFreeRequest,
  computeRunBodyHash,
  enqueueDeferredRunMessage,
  resolveRunModelRoute,
  resolveRunWorkspacePath,
  validateRunAttachments,
} from './create-run/prepare.js';
import {
  fallbackResolveContextWindow,
  type CreateRunCallOptions,
  type CreateRunOptions,
} from './create-run/types.js';

export function createRunStarter({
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
  nativeExecution,
  probeGateway,
  isShuttingDown,
  isSessionDeleting,
  isSessionConfiguring = () => false,
  sameSessionRunning,
  assertExecutionSlot,
  insertionAction,
  queueChanged,
  wakeQueue,
  resolveModelCapabilities = defaultModelCapabilities,
  resolveContextWindow,
}: CreateRunOptions) {
  const { effectiveConfig, connection, requireMagpieEnabled } = gateway;
  return async function createRun(
    sessionId: string,
    raw: unknown,
    retryOf: string | null = null,
    pending?: PendingSessionMessage,
    {
      reviewScope = false,
      channelRoute: requestedChannelRoute,
      targetProjectId,
      scheduleDispatch: requestedDispatch,
      validateChannelAdmission,
      command,
      desktopPlan = false,
    }: CreateRunCallOptions = {},
  ): Promise<SendSessionMessageResult> {
    if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
    if (isSessionDeleting(sessionId)) throw new AppError('SESSION_DELETING', '会话正在删除。', 409);
    const assertNotConfiguring = () => {
      if (isSessionConfiguring(sessionId))
        throw new AppError('SIDE_CHAT_CONFIGURING', '侧聊正在配置工作树，请稍后重试。', 409, true);
    };
    assertNotConfiguring();
    const intent = pending ? queuedIntent.parse(pending.intent) : undefined;
    const channelRoute = intent?.channelRoute ?? requestedChannelRoute;
    const scheduleDispatch = intent?.scheduleDispatch ?? requestedDispatch;
    const validateChannelRoute = channelRoute
      ? () => requireChannelQueueRoute(store, channelRoute, sessionId)
      : undefined;
    const rawInput = intent?.request ?? sessionMessageInput.parse(raw);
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
    const session = store.get('sessions', sessionId);
    const sideChat = store.sideChats.get(sessionId);
    const discussion = sideChat?.mode === 'discussion' && !sideChat.promoted;
    assertSideChatInput(
      sideChat,
      input,
      Boolean(channelRoute || input.scheduleMeta || (!sideChat?.promoted && command)),
      session,
    );
    const retryScope = retryOf ? resolveRunScope(store.get('runs', retryOf)) : undefined;
    function currentScope(acceptedRunId?: string): RunScope {
      const route = validateChannelRoute?.();
      const task =
        scheduleDispatch &&
        requireScheduleDispatch(store, scheduleDispatch, sessionId, acceptedRunId);
      const expected = intent?.runScope ?? retryScope;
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
    }
    const runScope = currentScope();
    const workspaceFree = isWorkspaceFreeScope(runScope);
    const workspaceFreeToolPolicy = workspaceFree
      ? channelRoute
        ? 'text_only'
        : 'cross_project_readonly'
      : undefined;
    if (
      (intent?.runScope && runScopeKey(runScope) !== runScopeKey(intent.runScope)) ||
      (intent?.workspaceFreeToolPolicy &&
        workspaceFreeToolPolicy !== intent.workspaceFreeToolPolicy)
    )
      throw new AppError(queueScopeChanged, '排队时的执行范围已变化，请重新发送。', 409);
    const binding = workspaceFree ? undefined : store.gitWorktrees.forSession(sessionId);
    if (workspaceFree) {
      assertWorkspaceFreeRequest(input, command, scheduleDispatch, session.agentRevisionId);
    }
    validateChannelAdmission?.();
    const key = `${sessionId}:${command ? `command:${command.kind}:` : ''}${input.idempotencyKey}`;
    const bodyHash = computeRunBodyHash({
      input,
      targetProjectId,
      retryOf,
      agentRevisionId: session.agentRevisionId,
      existingHash: pending?.body_hash,
    });
    const existingReceipt = (): SendSessionMessageResult | undefined => {
      const previous = store.runReceipts.find(key);
      if (previous) {
        if (previous.bodyHash !== bodyHash)
          throw new AppError('IDEMPOTENCY_CONFLICT', '同一请求编号不能用于不同内容。', 409);
        return { run: store.get('runs', previous.runId) };
      }
      const item = pending ? undefined : messageQueue.receipt(key, bodyHash);
      return item ? { queuedMessage: item } : undefined;
    };
    const receipt = existingReceipt();
    if (receipt) return receipt;
    const { subagentSelections, ...message } = input;
    const planInput = preparePlanInput(
      store,
      session,
      message,
      command?.kind === 'plan',
      desktopPlan &&
        (command?.kind === 'plan' || (!command && !pending && !retryOf && !channelRoute)),
    );
    let { request, livePlan } = planInput;
    const validateReview = () => {
      const latest = pending && messageQueue.pending(sessionId, pending.id);
      if (!latest || latest.delivery || !hasQueueScopeError(latest.error))
        throw new AppError('QUEUE_CHANGED', '待复核的队列消息已变化。', 409);
    };
    // Missing fields in persisted queue intents retain the original project executor.
    const executor = intent
      ? (intent.executor ?? 'project-v1')
      : retryOf
        ? 'project-v1'
        : (request.executionPreference ?? 'project-v1');
    assertRunExecutionConstraints({
      request,
      retryOf,
      sessionStatus: session.status,
      reviewScope,
      hasIntentScope: Boolean(intent?.runScope),
      hasScheduleDispatch: Boolean(intent?.scheduleDispatch),
      hasChannelRoute: Boolean(channelRoute),
      validateReview,
      queueScopeChangedCode: queueScopeChanged,
    });
    if (executor === 'native-v1')
      assertNativeExecution(nativeExecution, session, request.mode, request.approvalMode);
    if (retryOf) {
      const priorRun = store.get('runs', retryOf);
      if (runScopeKey(resolveRunScope(priorRun)) !== runScopeKey(runScope))
        throw new AppError('RUN_SCOPE_MISMATCH', '重试运行的执行范围与原运行不一致。', 409);
    }
    const project = workspaceFree ? null : store.get('projects', runScope.projectId);
    const canDeferLease = Boolean(
      !workspaceFree &&
      (channelRoute?.sourceId || (sideChat && !sideChat.promoted)) &&
      !pending &&
      !retryOf &&
      !command,
    );
    const isLeaseBusy = (error: unknown) =>
      error instanceof AppError && error.code === 'GIT_DIRECTORY_BUSY';
    const targets =
      project && (!command || command.kind === 'plan') && !channelRoute && !sideChat && !retryOf
        ? prepareSubagentBindings(request, session, executor, () => agents.list?.(project.id) ?? [])
        : undefined;
    const { workspacePath, leaseBusy } = await resolveRunWorkspacePath({
      project,
      discussion,
      worktrees,
      session,
      runScope,
      canDeferLease,
    });
    const {
      revision,
      capabilities,
      bundle,
      effectiveMode,
      resolvedAdvisor,
      resolvedInput,
      initialScope,
      recheckScope,
    } = prepareRunScope({
      agents,
      extensions,
      inheritance,
      skills,
      advisors,
      browserAccess,
      runScope,
      workspaceFreeToolPolicy,
      session,
      request,
      discussion,
      executor,
      retryOf,
      workspacePath,
      binding,
      allowedSkillIds: !reviewScope && intent?.skillIds ? new Set(intent.skillIds) : undefined,
    });
    if (effectiveMode !== request.mode) {
      if (executor === 'native-v1')
        assertNativeExecution(nativeExecution, session, effectiveMode, request.approvalMode);
      request = {
        ...request,
        mode: effectiveMode,
        ...(effectiveMode === 'readonly'
          ? { approvalMode: undefined, maxSearchChargeFen: undefined }
          : {}),
      };
    }
    const defaults = effectiveConfig();
    const priorConfig = retryOf ? store.get('runs', retryOf).config : undefined;
    const model =
      intent?.model ?? priorConfig?.model ?? request.model ?? session.draft.model ?? defaults.model;
    const effort = priorConfig ? priorConfig.effort : (request.effort ?? session.draft.effort);
    const resolvedRoute = resolveRunModelRoute({ gateway, defaults, model, effort });
    const { config: selectedConfig, target: resolvedTarget } = resolvedRoute;
    const usingMagpie = resolvedTarget.providerKind === 'magpie';
    const side =
      sideChat &&
      prepareSideChatPolicy({
        store,
        gateway,
        chat: sideChat,
        session,
        selectedConfig,
        scope: runScope,
        queuedRouteKey: intent?.sideChatRouteKey,
        wantsWrite: request.mode === 'edit',
      });
    await validateRunAttachments({
      store,
      sessionId,
      attachmentIds: request.attachmentIds,
      discussion,
      model,
      selectedConfig,
      resolveModelCapabilities,
    });
    const planned = initialScope();
    const resolveBindings =
      targets && project && workspacePath && !resolvedAdvisor && !side
        ? () =>
            targets.resolve({
              projectId: project.id,
              projectRoot: project.path,
              workingDirectory: workspacePath,
              mode: request.mode,
            })
        : undefined;
    const subagentBindings = resolveBindings ? await resolveBindings() : undefined;
    assertSubagentSelections(subagentSelections, subagentBindings);
    if (intent) assertSubagentBindings(intent.subagentBindings, subagentBindings);
    // Automatic MCP mounts belong to the execution scope, not the user's message references.
    const messageExtensions = bundle?.used.filter(
      (ref) => ref.kind !== 'mcp' || request.extensionSelections.some(({ id }) => id === ref.id),
    );
    const validateSession = (checkLease = true, acceptedRunId?: string) => {
      validateChannelAdmission?.();
      if (runScopeKey(currentScope(acceptedRunId)) !== runScopeKey(runScope))
        throw new AppError(queueScopeChanged, '执行范围已变化，请重新发送。', 409);
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      if (isSessionDeleting(sessionId))
        throw new AppError('SESSION_DELETING', '会话正在删除。', 409);
      if (usingMagpie) requireMagpieEnabled();
      assertNotConfiguring();
      side?.validate();
      if (workspacePath !== null && !discussion && checkLease)
        worktrees.assertUnlocked(workspacePath);
      const latest = store.get('sessions', sessionId);
      if (latest.status !== 'active') throw new AppError('SESSION_ARCHIVED', '会话已归档。', 409);
      if (latest.agentRevisionId !== session.agentRevisionId)
        throw new AppError('AGENT_CHANGED', '会话的智能体版本已变化，请重试。', 409);
      if (project && revision) agents.requireReady(project.id, revision.id);
      planInput.validate(latest);
      return latest;
    };
    const accepted = (latest: Session) =>
      store.update(
        'sessions',
        sessionId,
        acceptedMessageChanges(
          latest,
          session,
          request,
          executor,
          retryOf,
          messageExtensions,
          Boolean(validateChannelRoute || command),
          livePlan,
        ),
      );
    const sendToQueue = (latest: Session): SendSessionMessageResult =>
      enqueueDeferredRunMessage({
        store,
        messageQueue,
        insertionAction,
        sessionId,
        latest,
        key,
        bodyHash,
        request,
        model,
        plannedScope: planned.scope,
        subagentBindings,
        plannedSkills: planned.skills,
        runScope,
        workspaceFreeToolPolicy,
        scheduleDispatch,
        executor,
        usedExtensions: messageExtensions,
        skillScope: bundle?.skillScope,
        sideChatRouteKey: side?.metadata.routeKey,
        channelRoute,
        livePlan,
        command,
        accepted,
        acceptPlanInput: planInput.accept,
      });
    const shouldQueue = () =>
      !pending && !retryOf && (sameSessionRunning(sessionId) || messageQueue.hasPending(sessionId));
    const defer = () => {
      const result = store.transaction(
        () => existingReceipt() ?? sendToQueue(validateSession(!canDeferLease)),
      );
      queueChanged(sessionId);
      wakeQueue();
      return result;
    };
    if (leaseBusy || shouldQueue() || (channelRoute?.sourceId && !pending)) return defer();
    if (intent && !reviewScope && planned.scope !== intent.scope)
      throw new AppError(queueScopeChanged, '排队时的授权范围已变化，请复核后继续。', 409);
    if (
      probeGateway &&
      resolvedTarget.providerKind !== 'provider' &&
      !(await connection(selectedConfig, usingMagpie)).available
    )
      throw new AppError(
        'SDK_UNAVAILABLE',
        `无法连接本机 ${usingMagpie ? 'Magpie' : 'Shunt'}，请先启动网关或检查设置；任务尚未开始，输入已保留。`,
        503,
        true,
      );
    const { context, images } =
      workspacePath !== null && (request.contextPaths.length || request.attachmentIds.length)
        ? await loadMessageContext({
            files,
            sessionId,
            workspacePath,
            resolvedInput,
            contextPaths: request.contextPaths,
            attachmentIds: request.attachmentIds,
          })
        : emptyMessageContext(resolvedInput);
    if (!discussion && binding) {
      try {
        if ((await worktrees.resolveSession(session, runScope)) !== workspacePath)
          throw gitError('WORKTREE_CHANGED', '工作树已变化，请重新发送。');
      } catch (error) {
        if (canDeferLease && isLeaseBusy(error)) return defer();
        throw error;
      }
    }
    const promptMessageId = randomUUID();
    const resolvedContext = resolveContextWindow
      ? await Promise.resolve(resolveContextWindow(model, selectedConfig)).catch(() =>
          fallbackResolveContextWindow(model, selectedConfig),
        )
      : fallbackResolveContextWindow(model, selectedConfig);
    const run = buildRunRecord({
      sessionId,
      projectId: project ? project.id : null,
      workspacePath,
      discussion,
      livePlan,
      sideMetadata: side?.metadata,
      command,
      channelRoute,
      runScope,
      workspaceFreeToolPolicy,
      request,
      executor,
      plannedScope: planned.scope,
      retryOf,
      resolvedContext,
      selectedConfig,
      usedExtensions: messageExtensions,
      advisor: resolvedAdvisor
        ? {
            id: resolvedAdvisor.advisor.id,
            name: resolvedAdvisor.advisor.name,
            mode: resolvedAdvisor.advisor.mode,
            hash: resolvedAdvisor.advisor.hash,
            ...(resolvedAdvisor.memberSnapshots?.length
              ? { members: resolvedAdvisor.memberSnapshots }
              : {}),
          }
        : undefined,
      revision,
      capabilities,
    });
    if (resolveBindings && pending)
      assertSubagentBindings(subagentBindings, await resolveBindings());
    targets?.verify();
    if (subagentBindings !== undefined) run.subagentBindings = subagentBindings;
    const raced = commitAcceptedRunTransaction({
      store,
      worktrees,
      messageQueue,
      assertExecutionSlot,
      run,
      sessionId,
      key,
      bodyHash,
      promptMessageId,
      requestText: request.text,
      model,
      workspacePath,
      workspaceFree,
      discussion,
      canDeferLease,
      hasSideChat: Boolean(side),
      livePlan,
      plannedScope: planned.scope,
      pending,
      retryOf,
      reviewScope,
      command,
      channelRoute,
      scheduleDispatch,
      existingReceipt,
      validateSession,
      recheckScope,
      shouldQueue,
      sendToQueue,
      accepted,
      acceptPlanInput: planInput.accept,
      validateReview,
    });
    if (raced) {
      if (raced.queuedMessage) {
        queueChanged(sessionId);
        wakeQueue();
      }
      return raced;
    }
    return dispatchAcceptedRun({
      store,
      runner,
      wakeQueue,
      run,
      sessionId,
      resolvedInput,
      context,
      mcp: bundle?.mcp,
      skills: planned.skills,
      validateSession: () => validateSession(true, run.id),
      images,
      promptMessageId,
    });
  };
}

export type StartRun = ReturnType<typeof createRunStarter>;
