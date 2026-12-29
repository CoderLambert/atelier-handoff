/**
 * @file 执行单次智能体运行的 SDK 会话装配、工具钩子与流消费。
 * @implementation 从原 server/infra/agent/agent.ts 拆分；收尾清理委托给 finalize-run.ts。
 * @updated 2026-12-29T00:42:00-08:00
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import {
  findPluginManifest,
  isPluginEnabled,
  toRuntimePluginManifest,
} from '#shared/plugins/index.js';
import { workspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { AppError, isErrnoException, now, type Run } from '#shared/types.js';
import {
  createRunHarnessProgress,
  createToolFeedbackCollector,
  type ProgressSignal,
} from '#server/infra/agent/harness-progress.js';
import { NativeBashTasks } from '#server/infra/agent/native-bash.js';
import { nativeSdkOptions, projectInstructionContext } from '#server/infra/agent/native-harness.js';
import { RequestTiming } from '#server/infra/agent/request-timing.js';
import { SubagentRun } from '#server/infra/agent/subagent-run.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { getPlatformCapabilities } from '#server/infra/platform/capabilities.js';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import { executeSkillPackage } from '#server/infra/skills/package-runtime.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import { readSkillToolBindings } from '#server/infra/skills/tool-bindings.js';
import {
  createPluginLifecycleService,
  createPluginRunHooks,
  createPluginStorageService,
} from '#server/modules/plugins/index.js';
import { resolveModelTarget } from '#server/modules/providers/index.js';
import { RunAcceptanceStop } from '../acceptance/stop.js';
import { assembleRunTools } from '../plan/live-sdk.js';
import { createRunPlanning } from '../plan/planning.js';
import { PlanProposalSdk } from '../plan/proposal-sdk.js';
import { buildInitialPrompt, RunEnvironment } from '../run-environment.js';
import { resolveRunExecutionContext, systemPromptForRun } from '../run-execution-scope.js';
import { createRunProcessOwner } from '../run-process-owner.js';
import { createStoredTranscriptLedger } from '../run-transcript-ledger.js';
import { createControlledCanUseTool } from '../sdk/controlled-approval.js';
import type { AgentRuntimeConnection } from '../sdk/runtime-adapter.js';
import { SdkTaskCoordinator } from '../sdk/task-coordinator.js';
import { buildRunSdkToolOptions, buildSubagentToolLists } from '../sdk/tool-options.js';
import { LiveTurnCoordinator, type AttachmentImages } from '../sdk/turn-coordinator.js';
import { withSideChatSeed, verifiedSideChatInput } from '../side-chat/policy.js';
import { createToolCallRecorder } from '../tools/call-recorder.js';
import { createRunToolHooks } from '../tools/hooks.js';
import { ToolInvocationGate } from '../tools/invocation-gate.js';
import {
  recordTurnAnchor,
  resolveRunSdkResume,
  type CompletedTurnAnchor,
} from './compact-resume.js';
import { finalizeAgentRun } from './finalize-run.js';
import type { AgentRunContext, LiveRun } from './types.js';

export async function executeAgentRun(
  ctx: AgentRunContext,
  run: Run,
  inputText: string,
  live: LiveRun,
  mcp: EnabledMcp[],
  skills: RunSkill[],
  validateAgent?: () => void,
  images?: AttachmentImages,
  promptMessageId?: NonNullable<SDKUserMessage['uuid']>,
): Promise<void> {
  const signal = live.cancellation.signal;
  const native = run.executor === 'native-v1';
  if (
    native &&
    (run.mode !== 'edit' || run.agent || run.retryOf || getPlatformCapabilities().os === 'other')
  )
    throw new AppError('NATIVE_EXECUTION_UNAVAILABLE', '此运行不支持本机执行。', 409);
  const execCtx = resolveRunExecutionContext({ store: ctx.store, run, skills, native });
  const { runScope, workspaceFree, projectId, assistant, workingDirectory } = execCtx;
  if (workspaceFree && (native || run.mode !== 'readonly'))
    throw new AppError('WORKSPACE_FREE_READONLY', '无项目会话仅支持只读运行。', 403);
  const proposal = workspaceFree
    ? undefined
    : PlanProposalSdk.forRun(run, ctx.store, workingDirectory);
  if (proposal) skills = [];
  const session = ctx.store.get('sessions', run.sessionId);
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const toolSignal = () => toolContext.getStore() ?? signal;
  const verifyCurrent = () => {
    toolSignal().throwIfAborted();
    if (turn.isClosing) throw new AppError('RUN_STOPPED', '运行正在收尾。', 409);
    acceptance.requireInputReady();
    validateAgent?.();
  };
  const delegate =
    !workspaceFree && !assistant && !proposal && process.env.ATELIER_DISABLE_SUBAGENTS !== '1';
  const planning = createRunPlanning(ctx.store, run, verifyCurrent, { delegate });
  let isLivePlanEditing = () => false;
  const allowed = (capability: Parameters<typeof planning.allowed>[0]) =>
    (!proposal ||
      isLivePlanEditing() ||
      capability === 'read' ||
      capability === 'search' ||
      capability === 'attachments') &&
    planning.allowed(capability);
  const verifyDispatch = async () => {
    if (run.workspacePath) await ctx.verifyWorkspace?.(run);
    verifyCurrent();
  };
  const { automaticSkills, skillBindings, weatherEnabled, candidates, packages } = execCtx;
  const skillCalls = new Map<string, RunSkill>();
  const sdkDirectory = join(ctx.store.directory, 'sdk', session.id);
  const environment = new RunEnvironment({
    native,
    sdkDirectory,
    event: (type, payload) => ctx.store.event(run.id, session.id, type, payload),
  });
  const { documentPaths } = environment;
  const modelId = resolveModelTarget(run.config).upstreamModelId;
  const resume = await resolveRunSdkResume({
    store: ctx.store,
    session,
    run,
    proposal,
    workingDirectory,
    sdkDirectory,
    forkTranscript: ctx.forkTranscript,
  });
  const { configKey, resumeExisting, checkpoint, historyContext, sdkSessionId, recovery } = resume;
  const requestTiming = new RequestTiming();
  let connection: AgentRuntimeConnection | undefined;
  const trackProcessTree =
    native || (!workspaceFree && !proposal && run.mode === 'edit' && allowed('command'));
  const processOwner = createRunProcessOwner({
    native: trackProcessTree,
    abortController: live.cancellation,
    event: (type, payload) => ctx.store.event(run.id, session.id, type, payload),
  });
  const { progress, mode } = createRunHarnessProgress(run, native);
  const notices = new Map<string, ProgressSignal>();
  const reconcile = new Set<string>();
  const feedbackFor = createToolFeedbackCollector({
    progress,
    notices,
    reconcile,
    onFeedback: (payload) => ctx.store.event(run.id, session.id, 'harness.progress', payload),
  });
  let failure: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const toolWork = new Map<Promise<unknown>, string | undefined>();
  const acceptance = new RunAcceptanceStop(
    run,
    ctx.store,
    ctx.files,
    signal,
    sdkSessionId,
    promptMessageId,
  );
  const runFiles = acceptance.publicationFiles();
  const subagents = new SubagentRun(run, sdkSessionId, native, ctx.store, (id, status, summary) => {
    toolGate.revokeForActor(id);
    finishTool(
      id,
      status === 'stopped' || status === 'interrupted' ? 'stopped' : status === 'completed',
      summary ?? (status === 'completed' ? '子任务已返回报告。' : '子任务未完成。'),
    );
  });
  const toolGate = new ToolInvocationGate((id) => subagents.isActive(id));
  const writeProject = <T>(effect: () => Promise<T>) =>
    ctx.writes.run(verifyDispatch, effect, workingDirectory);
  const bash =
    !workspaceFree && !proposal
      ? new NativeBashTasks(sdkSessionId, (id, execution) => {
          const record = ctx.store.get('tools', id);
          if (record.endedAt) return;
          ctx.store.update('tools', id, { bashExecution: execution });
          ctx.store.event(run.id, session.id, 'tool.bash_updated', { toolCallId: id });
        })
      : undefined;
  const tasks = new SdkTaskCoordinator(subagents, bash);
  const createAssistant = () =>
    ctx.store.put('messages', {
      id: randomUUID(),
      runId: run.id,
      sessionId: run.sessionId,
      role: 'assistant',
      text: '',
      createdAt: now(),
    }).id;
  const ledger = createStoredTranscriptLedger(ctx.store, run);
  const presentQuestion = (question: string) => ledger.recordQuestion(createAssistant(), question);
  let assistantId = ledger.initialize(promptMessageId, createAssistant);
  const completedTurns: CompletedTurnAnchor[] = [{ promptMessageId, assistantId }];
  const turn = new LiveTurnCoordinator({
    native,
    sdkSessionId,
    signal,
    liveInput: proposal ? {} : live,
    tasks,
    blockedByLocalWork: () =>
      (!native && subagents.active) ||
      [...toolWork.values()].some((subagentId) => !native || !subagentId) ||
      ctx.store.get('runs', run.id).status === 'awaiting_permission',
    onInputCheckpoint: () => ctx.onInputCheckpoint?.(session.id),
    persistInput: (message) => {
      assistantId = ledger.recordUserInput(message.id, (transcriptOrder) => {
        ctx.store.put('messages', {
          id: message.id,
          runId: run.id,
          sessionId: session.id,
          role: 'user',
          text: message.text,
          createdAt: now(),
          transcriptOrder,
        });
        return createAssistant();
      });
      completedTurns.push({ promptMessageId: message.id, assistantId });
      acceptance.replaceInput(message.text, message.id);
    },
    publishInput: (messageId) =>
      ctx.store.event(run.id, session.id, 'message.delta', { messageId }),
    acknowledgeTranscriptInput: (messageId) => ledger.acknowledgeInput(messageId),
    event: (type, payload) => ctx.store.event(run.id, run.sessionId, type, payload),
  });
  live.hasLiveInputSlot = () => turn.hasLiveInputSlot();
  const {
    appToolId,
    createTool,
    finishTool,
    finishWithBashLog,
    finishBashTask,
    pagedOutputIds,
    capturing,
  } = createToolCallRecorder({
    run,
    sessionId: session.id,
    sdkDirectory,
    sdkSessionId,
    signal,
    store: ctx.store,
    files: ctx.files,
    ledger,
    tasks,
    progress,
    progressMode: mode,
    requestTiming,
    subagents,
    turn,
    bash,
    skillCalls,
    reconcile,
    notices,
    toolWork,
    getStopSubagent: () => live.stopSubagent,
    cleanError: (error, maxChars) => ctx.cleanError(error, maxChars),
  });
  const pluginBase = {
    repo: ctx.store.plugins,
    transaction: <T>(w: () => T) => ctx.store.transaction(w),
    emitEvent: ctx.store.event.bind(ctx.store),
  };
  const pluginLifecycle = ctx.pluginLifecycle ?? createPluginLifecycleService(pluginBase);
  const pluginStorage =
    ctx.pluginStorage ?? createPluginStorageService({ ...pluginBase, lifecycle: pluginLifecycle });
  const { mcpServers, bindingGuidance, mcpInputs, livePlan } = assembleRunTools(
    {
      run,
      projectId,
      runScope,
      listProjectNames: () => new Map(ctx.store.list('projects').map((p) => [p.id, p.name])),
      workingDirectory,
      native,
      automaticApproval: () => ctx.store.get('runs', run.id).approvalMode === 'automatic',
      getCurrentRun: () => ctx.store.get('runs', run.id),
      allowed,
      verifyCurrent,
      verifyDispatch,
      signal,
      toolSignal,
      branchSignal: (id) => subagents.branchSignal(id),
      toolContext,
      toolWork,
      sendInsertion: () => turn.sendInsertion(),
      claimTool: (ticket, name, args) => toolGate.claim(ticket, name, args),
      finishTool,
      cleanError: (error) => ctx.cleanError(error, Infinity),
      pagedOutputIds,
      updatePlan: planning.updatePlan,
      requestClarification: (question, sdkPromptId) =>
        acceptance.requestClarification(question, sdkPromptId, presentQuestion),
      getTool: (id) => ctx.store.get('tools', id),
      listSessionUiTools: () => ctx.store.list('tools').filter((t) => t.sessionId === session.id),
      getExtension: (id) => ctx.store.get('extensions', id),
      event: (type, payload) => ctx.store.event(run.id, session.id, type, payload),
      hasActiveUiClient: () => ctx.store.events.listenerCount('sse.client') > 0,
      isPluginEnabled: (pluginId, targetProjectId = projectId) => {
        const external = ctx.store.plugins.listInstalled().map(toRuntimePluginManifest);
        const manifest = findPluginManifest(pluginId, external);
        if (!manifest) return false;
        return isPluginEnabled(manifest, ctx.store.plugins.readPreferences(), targetProjectId);
      },
      pluginLifecycle,
      pluginStorage,
      pluginWorkerHost: ctx.pluginWorkerHost,
      lsp: ctx.lsp,
      terminals: ctx.terminals,
      quickCommands: ctx.quickCommands,
      approve: (operation, scope) =>
        ctx.permissions.request(run, workingDirectory, operation, scope),
      writeProject,
      artifacts: runFiles,
      browserAccess: ctx.browserAccess,
      mcp,
      mcpSessions: ctx.mcpSessions,
      skillBindings,
      readSkillBindings: (id) => (projectId ? readSkillToolBindings(ctx.store, projectId, id) : []),
      weatherEnabled,
      packages,
      storage: ctx.store.directory,
      executePackage: (options) =>
        executeSkillPackage({ ...options, run, storage: ctx.store.directory, files: runFiles }),
      schedules: ctx.schedules,
      tickets: ctx.tickets,
      branchOrchestration: ctx.branchOrchestration,
    },
    proposal &&
      run.livePlan && {
        proposal,
        store: ctx.store,
        sdkSessionId,
        getConnection: () => connection,
        cancellation: live.cancellation,
        capability: planning.allowed,
      },
  );
  if (livePlan) isLivePlanEditing = () => livePlan.isEditing;
  if (bindingGuidance.length)
    ctx.store.event(run.id, session.id, 'skill.tools_resolved', { entries: bindingGuidance });
  const { exploreTools, workerTools } = buildSubagentToolLists({
    native,
    canRead: allowed('read'),
    canSearch: allowed('search'),
    canWrite: run.mode === 'edit' && allowed('write'),
    canCommand: run.mode === 'edit' && allowed('command'),
    hasAttachments: documentPaths.size > 0,
    taskGraph: planning.taskGraphEnabled,
    mcpInputs,
  });
  const pluginHooks = createPluginRunHooks(
    ctx,
    run,
    session.id,
    projectId,
    workspaceFree,
    workingDirectory,
  );
  try {
    if (resume.startupError) throw resume.startupError;
    signal.throwIfAborted();
    if (run.workspacePath) await ctx.verifyWorkspace?.(run);
    await resolveProjectPath(workingDirectory, '', { directory: true });
    livePlan?.bindWorkspace();
    const { env, attachmentGuidance, sdkTemp } = await environment.prepare({
      config: run.config,
      modelId,
      resolvedContext: run.resolvedContext,
      signal,
      skills: workspaceFree ? [] : skills,
      automaticSkills,
      privateDirectory: resume.privateDirectory,
      attachments:
        !workspaceFree && allowed('attachments')
          ? {
              ids: run.attachmentIds,
              file: (id) => ctx.files.attachmentFile(id, session.id),
              clean: (error) => ctx.cleanError(error),
            }
          : undefined,
    });
    const finishBashTaskForRun = (task: Parameters<typeof finishBashTask>[0]) =>
      finishBashTask(task, sdkTemp);
    const hooks = createRunToolHooks({
      pluginAgentHooks: pluginHooks?.dispatcher,
      pluginHookContext: pluginHooks?.context,
      run,
      projectId: projectId ?? '',
      sessionId: session.id,
      workingDirectory,
      native,
      delegate,
      sdkSessionId,
      signal,
      store: ctx.store,
      files: ctx.files,
      documentPaths,
      candidates,
      skillCalls,
      verifyWorkspace: ctx.verifyWorkspace,
      verifyCurrent,
      allowed,
      subagents,
      bash,
      turn,
      ledger,
      toolGate,
      mcpInputs,
      proposal,
      isLivePlanEditing,
      exploreTools,
      workerTools,
      pagedOutputIds,
      taskGraph: planning.taskGraph,
      updatePlan: planning.updatePlan,
      appToolId,
      createTool,
      finishTool,
      finishWithBashLog,
      finishBashTask: finishBashTaskForRun,
      feedbackFor,
      cleanError: (error, maxChars) => ctx.cleanError(error, maxChars),
    });
    verifyCurrent();
    ledger.startFlushing();
    ctx.store.update('runs', run.id, { status: 'running', startedAt: now() });
    ctx.store.event(run.id, run.sessionId, 'run.status_changed', { status: 'running' });
    const controlledCanUseTool =
      !native && !workspaceFree
        ? createControlledCanUseTool({
            run,
            workingDirectory,
            runSignal: signal,
            permissions: ctx.permissions,
            appToolId,
            branchSignal: (aid) => {
              const a = subagents.actor(aid);
              return a ? subagents.branchSignal(a.id) : undefined;
            },
            finishTool,
            cleanError: (e) => ctx.cleanError(e),
            allowed,
            isEditMode: () => ctx.store.get('runs', run.id).mode === 'edit',
            verifyDispatch,
          })
        : undefined;
    connection = ctx.runtimeAdapter.start({
      prompt: run.sideChat ? verifiedSideChatInput(turn.input, verifyCurrent) : turn.input,
      cwd: workingDirectory,
      model: modelId,
      effort: run.config.effort,
      toolOptions: buildRunSdkToolOptions({
        native,
        read: !workspaceFree && (allowed('read') || documentPaths.size > 0),
        glob: !workspaceFree && allowed('read'),
        search: !workspaceFree && allowed('search'),
        write: !workspaceFree && run.mode === 'edit' && allowed('write'),
        command: !workspaceFree && run.mode === 'edit' && allowed('command'),
        workspaceFree,
        delegate,
        exploreTools,
        workerTools,
        skills: [...candidates.keys()],
        plugins: environment.plugins,
        mcpServers,
        planning,
        canUseTool: controlledCanUseTool,
        proposalPermission: proposal?.canUseTool({
          mcpInputs,
          matches: (ticket, name, args, useId) =>
            toolGate.matches(ticket, name, args, appToolId(useId)),
          verifyDispatch,
          onSaved: () => turn.onClosing(),
          review: livePlan?.review,
          onLiveEdit:
            livePlan && controlledCanUseTool
              ? {
                  isEditing: () => livePlan.isEditing,
                  verifyEditing: livePlan.verifyEditing,
                  canUseTool: controlledCanUseTool,
                }
              : undefined,
        }),
      }),
      ...(run.config.limitExecution ? { maxTurns: run.config.maxTurns } : {}),
      ...(resumeExisting ? { resumeSessionId: sdkSessionId } : { sessionId: sdkSessionId }),
      env: { ...env, CLAUDE_CODE_ENABLE_TASKS: planning.enableTasksEnv },
      abortController: livePlan?.sdkCancellation ?? live.cancellation,
      systemPrompt: proposal
        ? undefined
        : systemPromptForRun({
            workspaceFree,
            workspaceFreeToolPolicy: workspaceFreeToolPolicy(run),
            approvalMode: run.approvalMode,
            delegate,
            planGuidance: planning.planGuidance,
            assistant,
          }),
      ...(native ? { nativeOptions: nativeSdkOptions(planning.planGuidance) } : {}),
      hooks: proposal
        ? {
            ...hooks,
            PostToolBatch: livePlan?.postBatch,
            UserPromptSubmit: acceptance.hooks.UserPromptSubmit,
          }
        : { ...hooks, ...acceptance.hooks },
      spawnClaudeCodeProcess: processOwner.spawnClaudeCodeProcess,
    });
    if (run.config.limitExecution)
      timer = setTimeout(() => ctx.cancel(run.id, 'timeout'), run.config.timeoutMs);
    const loadRules = !resumeExisting && !workspaceFree && !proposal && !run.sideChat;
    turn.enqueueInitialPrompt(
      buildInitialPrompt({
        pluginPromptContext: await pluginHooks?.beforePromptAssemble(
          { inputText, resumeExisting },
          signal,
        ),
        native,
        mode: run.mode,
        purpose: run.purpose,
        selectedSkill: !proposal && execCtx.hasSelectedSkill,
        projectInstructions: loadRules ? projectInstructionContext(workingDirectory) : '',
        checkpoint,
        historyContext:
          recovery && run.sideChat
            ? withSideChatSeed(ctx.store.sideChats.get(session.id), historyContext)
            : proposal
              ? proposal.withPreviousDraft(historyContext, recovery?.runs)
              : historyContext,
        packageNames: [...packages.keys()],
        nativePackagePaths: environment.nativePackagePaths(skills),
        weatherEnabled,
        bindingGuidance,
        attachmentGuidance,
        inputText,
      }),
      images,
      promptMessageId,
      run.literalInitialPrompt,
    );
    ({ failure } = await ctx.runtimeAdapter.consume({
      connection,
      run,
      sessionId: session.id,
      configKey,
      resumeExisting,
      planHandoff:
        livePlan?.intentionalStop ??
        (proposal && ((result) => proposal.isHandoff(result, sdkSessionId))),
      initialModel: modelId,
      initialCost: resumeExisting ? (session.sdkCostTotal ?? null) : 0,
      signal,
      live,
      store: ctx.store,
      turn,
      ledger,
      tasks,
      subagents,
      bash,
      requestTiming,
      candidates,
      capturing,
      appToolId,
      finishTool,
      finishBashTask: finishBashTaskForRun,
      getAssistantId: () => assistantId,
      setAssistantAnchor: (anchor, owner) => recordTurnAnchor(completedTurns, anchor, owner),
      cleanError: (error, maxChars) => ctx.cleanError(error, maxChars),
      resolveModelPricing: ctx.resolveModelPricing,
    }));
    turn.onClosing();
    const result = turn.result;
    if (
      !run.purpose &&
      !failure &&
      !signal.aborted &&
      result?.subtype === 'success' &&
      !result.is_error
    )
      failure = await acceptance.finalFailure(result.result);
  } catch (error) {
    failure = ctx.cleanError(error);
    if (!signal.aborted) {
      if (connection)
        ledger.recordNotice('sdk-stream-error', (position) => ({
          ...position,
          kind: 'api_error',
          code: 'stream_error',
        }));
      ctx.store.event(run.id, session.id, 'sdk.error', {
        stage: connection ? 'stream' : 'startup',
        code: isErrnoException(error) ? (error.code ?? null) : null,
      });
    }
  } finally {
    await finalizeAgentRun({
      ctx,
      run,
      sessionId: session.id,
      configKey,
      trackProcessTree,
      live,
      failure,
      timer,
      connection,
      proposal,
      livePlan,
      turn,
      acceptance,
      toolWork,
      subagents,
      bash,
      ledger,
      processOwner,
      environment,
      requestTiming,
      toolGate,
      completedTurns,
      finishTool,
      pluginHooks,
    });
  }
}
