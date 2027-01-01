/**
 * @file 执行单次智能体运行的 SDK 会话装配、工具钩子与流消费。
 * @implementation 普通动态委派装配时复核点名快照，提案调查单独装配；分别核验角色回执，清理由 finalize-run.ts 负责。
 * @updated 2027-01-02T00:57:40+08:00
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { AppError, isErrnoException, now, type Run } from '#shared/types.js';
import {
  createRunHarnessProgress,
  createToolFeedbackCollector,
  type ProgressSignal,
} from '#server/infra/agent/harness-progress.js';
import { NativeBashTasks } from '#server/infra/agent/native-bash.js';
import { RequestTiming } from '#server/infra/agent/request-timing.js';
import { SubagentRun } from '#server/infra/agent/subagent-run.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { getPlatformCapabilities } from '#server/infra/platform/capabilities.js';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import { executeSkillPackage } from '#server/infra/skills/package-runtime.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import { readSkillToolBindings } from '#server/infra/skills/tool-bindings.js';
import { createPluginRunHooks } from '#server/modules/plugins/index.js';
import { resolveModelTarget } from '#server/modules/providers/index.js';
import { selectEngine } from '../engines/router/selection.js';
import { executeExternalRun } from '../engines/router/execute.js';
import { executeSideDiscussion } from '../side-chat/discussion.js';
import { resolveRunSubagents } from '#server/modules/subagents/index.js';
import { RunAcceptanceStop } from '../acceptance/stop.js';
import { supportsDeferredMcpToolLoading } from '../mcp-tools/disclosure-policy.js';
import { assembleRunTools } from '../plan/live-sdk.js';
import { createRunPlanning } from '../plan/planning.js';
import { PlanProposalSdk } from '../plan/proposal-sdk.js';
import { RunEnvironment } from '../run-environment.js';
import { resolveRunExecutionContext } from '../run-execution-scope.js';
import { createRunProcessOwner } from '../run-process-owner.js';
import { createControlledCanUseTool } from '../sdk/controlled-approval.js';
import type { AgentRuntimeConnection } from '../sdk/runtime-adapter.js';
import { SdkTaskCoordinator } from '../sdk/task-coordinator.js';
import { buildSubagentToolLists, canResolveDelegation } from '../sdk/tool-options.js';
import type { AttachmentImages } from '../sdk/turn-coordinator.js';
import { createToolCallRecorder } from '../tools/call-recorder.js';
import { createRunToolHooks } from '../tools/hooks.js';
import { ToolInvocationGate } from '../tools/invocation-gate.js';
import { pluginServices } from './plugin-services.js';
import { recordTurnAnchor, resolveRunSdkResume } from './compact-resume.js';
import { finalizeAgentRun } from './finalize-run.js';
import { bindRunMemory, createRunTurnState, startRunRuntimeSession } from './start-connection.js';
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
  const external = selectEngine(ctx, run, Boolean(images?.length));
  if (external) {
    const input = { inputText, promptMessageId, validateAgent };
    return executeExternalRun({ ctx, run, live, external, ...input });
  }
  if (run.sideChat?.mode === 'discussion')
    return executeSideDiscussion({
      store: ctx.store,
      run,
      input: inputText,
      live,
      validate: validateAgent,
      images,
      promptMessageId,
      timeout: () => ctx.cancel(run.id, 'timeout'),
    });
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
  const { ledger, presentQuestion, completedTurns, turn, getAssistantId } = createRunTurnState({
    store: ctx.store,
    run,
    sessionId: session.id,
    sdkSessionId,
    promptMessageId,
    native,
    proposal: Boolean(proposal),
    signal,
    live,
    tasks,
    subagents,
    toolWork,
    onInputCheckpoint: ctx.onInputCheckpoint,
    replaceAcceptanceInput: (text, messageId) => acceptance.replaceInput(text, messageId),
  });
  const recorder = createToolCallRecorder({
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
  const { appToolId, finishTool, finishBashTask, pagedOutputIds, capturing } = recorder;
  const deferredMcpSupported = supportsDeferredMcpToolLoading(resolveModelTarget(run.config));
  const { mcpServers, bindingGuidance, mcpInputs, deferredMcpTools, livePlan } = assembleRunTools(
    {
      run,
      projectId,
      runScope,
      listProjectNames: () => new Map(ctx.store.list('projects').map((p) => [p.id, p.name])),
      workingDirectory,
      native,
      deferredToolLoading: deferredMcpSupported,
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
      ...pluginServices(ctx, projectId),
      lsp: ctx.lsp,
      collaboration: ctx.collaboration?.(run, 'claude', (operation, scope) =>
        ctx.permissions.request(run, workingDirectory, operation, scope),
      ),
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
  const toolLists = buildSubagentToolLists({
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
    const delegation =
      delegate && projectId && canResolveDelegation(run, session, projectId)
        ? subagents.bindDelegation(
            await resolveRunSubagents({
              projectId,
              projectRoot: ctx.store.get('projects', projectId).path,
              workingDirectory,
              prompt: run.prompt,
              expectedBindings: run.subagentBindings,
              mode: run.mode,
              parentTools: toolLists.workerTools,
              listProfiles: ctx.listProfiles,
            }),
          )
        : undefined;
    if (proposal && ctx.verifyWorkspace && !assistant)
      await proposal.bindInvestigation({ subagents, ...toolLists, listProfiles: ctx.listProfiles });
    livePlan?.bindWorkspace();
    const { env, attachmentGuidance, sdkTemp } = await environment.prepare({
      config: run.config,
      modelId,
      resolvedContext: run.resolvedContext,
      signal,
      skills: workspaceFree ? [] : skills,
      automaticSkills,
      privateDirectory: resume.privateDirectory,
      deferredToolLoading: deferredMcpTools,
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
      ...toolLists,
      ...recorder,
      taskGraph: planning.taskGraph,
      updatePlan: planning.updatePlan,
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
            branchSignal: (aid) => subagents.ensureBranchSignal(subagents.actor(aid).id),
            finishTool,
            cleanError: (e) => ctx.cleanError(e),
            allowed,
            isEditMode: () => ctx.store.get('runs', run.id).mode === 'edit',
            verifyDispatch,
          })
        : undefined;
    ({ connection, timer } = await startRunRuntimeSession({
      runtimeAdapter: ctx.runtimeAdapter,
      run,
      sessionId: session.id,
      sdkSessionId,
      workingDirectory,
      modelId,
      native,
      workspaceFree,
      delegate,
      delegation,
      resumeExisting,
      allowed,
      documentPathsSize: documentPaths.size,
      ...toolLists,
      skillCandidates: [...candidates.keys()],
      plugins: environment.plugins,
      mcpServers,
      deferredMcpTools,
      planning,
      controlledCanUseTool,
      proposal,
      mcpInputs,
      matchesToolGate: (ticket, name, args, useId) =>
        toolGate.matches(ticket, name, args, appToolId(useId)),
      verifyCurrent,
      verifyDispatch,
      livePlan,
      liveCancellation: live.cancellation,
      env,
      assistant,
      hooks,
      acceptanceHooks: acceptance.hooks,
      spawnClaudeCodeProcess: processOwner.spawnClaudeCodeProcess,
      turn,
      onTimeout: () => ctx.cancel(run.id, 'timeout'),
      pluginHooks,
      ...bindRunMemory(ctx.store, run.id, projectId, ctx.learning, ctx.experience),
      signal,
      inputText,
      hasSelectedSkill: execCtx.hasSelectedSkill,
      checkpoint,
      recovery,
      sideChatSeed: ctx.store.sideChats.get(session.id),
      historyContext,
      packageNames: [...packages.keys()],
      nativePackagePaths: environment.nativePackagePaths(skills),
      weatherEnabled,
      bindingGuidance,
      attachmentGuidance,
      images,
      promptMessageId,
    }));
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
      getAssistantId,
      setAssistantAnchor: (anchor, owner) => recordTurnAnchor(completedTurns, anchor, owner),
      cleanError: (error, maxChars) => ctx.cleanError(error, maxChars),
      resolveModelPricing: ctx.resolveModelPricing,
    }));
    turn.onClosing();
    const result = turn.result;
    if (result?.subtype === 'success' && !result.is_error) {
      const missing = (delegation || proposal?.investigation) && subagents.delegationFailure();
      if (missing) failure = failure ? `${failure} ${missing}` : missing;
      if (!run.purpose && !failure && !signal.aborted)
        failure = await acceptance.finalFailure(result.result);
    }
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
