/**
 * @file 编排智能体运行、SDK 会话续接、工具生命周期与取消。
 * @implementation 协调 SDK 流、澄清、受控工具（含在线工作台探测）与子任务，将 Telegram 回复归属与运行终态一并保存。
 * @updated 2026-12-21T01:02:00-08:00
 */
import { createPluginLifecycleService, createPluginStorageService } from '#server/modules/plugins/index.js';
import { getPlatformCapabilities } from '#server/infra/platform/capabilities.js';
import { workspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { BashControl } from '#shared/run/bash-execution.js';
import {
  findPluginManifest,
  isPluginEnabled,
  toRuntimePluginManifest,
} from '#shared/plugins/index.js';
import { AppError, isErrnoException, now, type Run } from '#shared/types.js';
import { Store } from '#server/store.js';
import { PermissionService } from './permissions.js';
import { FileRecords } from '../attachments/artifacts.js';
import { resolveProjectPath } from '../attachments/files.js';
import { resolveModelTarget } from '#server/modules/providers/resolver.js';
import { nativeSdkOptions, projectInstructionContext } from './native-harness.js';
import {
  createRunHarnessProgress,
  createToolFeedbackCollector,
  type ProgressSignal,
} from './harness-progress.js';
import { redactSecrets } from '../tools/secret-redaction.js';
import { PlanProposalSdk } from '#server/modules/runs/plan/proposal-sdk.js';
import {
  recordTurnAnchor,
  resolveRunSdkResume,
  saveCompletedRunAnchors,
  type CompactForkTranscript,
  type CompletedTurnAnchor,
} from './compact-resume.js';
import { createControlledCanUseTool } from '#server/modules/runs/sdk/controlled-approval.js';
import {
  buildRunSdkToolOptions,
  buildSubagentToolLists,
} from '#server/modules/runs/sdk/tool-options.js';
import { RequestTiming } from './request-timing.js';
import { NativeBashTasks } from './native-bash.js';
import { SubagentRun } from './subagent-run.js';
import { McpSessions } from '../skills/extension-mcp.js';
import type { EnabledMcp } from '../skills/extensions.js';
import type { DesktopBrowserAccess } from '../desktop/browser-access.js';
import type { RunSkill } from '../skills/run-skills.js';
import { executeSkillPackage } from '../skills/package-runtime.js';
import { LiveTurnCoordinator } from '#server/modules/runs/sdk/turn-coordinator.js';
import type { AttachmentImages, LiveInput } from '#server/modules/runs/sdk/turn-coordinator.js';
import { finalizeUnfinishedRunTools } from '#server/modules/runs/recovery.js';
import { createStoredTranscriptLedger } from '#server/modules/runs/run-transcript-ledger.js';
import { buildInitialPrompt, RunEnvironment } from '#server/modules/runs/run-environment.js';
import { executeSideDiscussion } from '#server/modules/runs/side-chat/discussion.js';
import { verifiedSideChatInput, withSideChatSeed } from '#server/modules/runs/side-chat/policy.js';
import { createRunPlanning } from '#server/modules/runs/plan/planning.js';
import { createRunProcessOwner } from '#server/modules/runs/run-process-owner.js';
import {
  resolveRunExecutionContext,
  systemPromptForRun,
} from '#server/modules/runs/run-execution-scope.js';
import { resolveRunOutcome, type RunCancelReason } from '#server/modules/runs/run-outcome.js';
import { RunAcceptanceStop } from '#server/modules/runs/acceptance/stop.js';
import {
  defaultAgentRuntimeAdapter,
  type AgentRuntimeAdapter,
  type AgentRuntimeConnection,
} from '#server/modules/runs/sdk/runtime-adapter.js';
import { SdkTaskCoordinator } from '#server/modules/runs/sdk/task-coordinator.js';
import { createToolCallRecorder } from '#server/modules/runs/tools/call-recorder.js';
import { createPluginRunHooks } from '#server/modules/plugins/index.js';
import { createRunToolHooks } from '#server/modules/runs/tools/hooks.js';
import { ProjectWrites, ToolInvocationGate } from '#server/modules/runs/tools/invocation-gate.js';
import { type RunMcpToolHost } from '#server/modules/runs/mcp-tools/index.js';
import { assembleRunTools } from '#server/modules/runs/plan/live-sdk.js';
import { readSkillToolBindings } from '../skills/tool-bindings.js';
export type { AttachmentImages, LiveInput } from '#server/modules/runs/sdk/turn-coordinator.js';
interface LiveRun {
  cancellation: AbortController;
  reason?: RunCancelReason;
  done: Promise<void>;
  insert?: (message: LiveInput) => void | Promise<void>;
  hasLiveInputSlot?: () => boolean;
  canInsertNext?: () => boolean;
  canInsertNow?: () => boolean;
  controlBash?: (toolId: string, action: BashControl['action']) => Promise<void>;
  stopSubagent?: (id: string) => Promise<void>;
}
export interface Runner {
  start(
    run: Run,
    input: string,
    mcp?: EnabledMcp[],
    skills?: RunSkill[],
    validateAgent?: () => void,
    images?: AttachmentImages,
    promptMessageId?: NonNullable<SDKUserMessage['uuid']>,
  ): void | Promise<void>;
  insert?(id: string, message: LiveInput): void | Promise<void>;
  hasLiveInputSlot?(id: string): boolean;
  canInsertNext?(id: string): boolean;
  canInsertNow?(id: string): boolean | undefined;
  controlBash?(runId: string, toolId: string, action: BashControl['action']): Promise<void>;
  stopSubagent?(runId: string, subagentId: string): Promise<void>;
  stop(id: string, reason?: RunCancelReason): void;
  tickets?: RunMcpToolHost['tickets'];
  branchOrchestration?: RunMcpToolHost['branchOrchestration'];
  pluginLifecycle?: RunMcpToolHost['pluginLifecycle'];
  pluginStorage?: RunMcpToolHost['pluginStorage'];
  pluginWorkerHost?: RunMcpToolHost['pluginWorkerHost'];
  lsp?: RunMcpToolHost['lsp'];
  terminals?: RunMcpToolHost['terminals'];
  shutdown(): Promise<void>;
}
export class AgentRunner implements Runner {
  tickets?: RunMcpToolHost['tickets'];
  branchOrchestration?: RunMcpToolHost['branchOrchestration'];
  pluginLifecycle?: RunMcpToolHost['pluginLifecycle'];
  pluginStorage?: RunMcpToolHost['pluginStorage'];
  pluginWorkerHost?: RunMcpToolHost['pluginWorkerHost'];
  lsp?: RunMcpToolHost['lsp'];
  terminals?: RunMcpToolHost['terminals'];
  private readonly active = new Map<string, LiveRun>();
  private readonly writes = new ProjectWrites();
  constructor(
    private readonly store: Store,
    private readonly permissions: PermissionService,
    private readonly files: FileRecords,
    private readonly mcpSessions = new McpSessions(),
    private readonly browserAccess?: DesktopBrowserAccess,
    private readonly verifyWorkspace?: (run: Run) => Promise<void>,
    private readonly onInputCheckpoint?: (sessionId: string) => void,
    private readonly schedules?: RunMcpToolHost['schedules'],
    private readonly runtimeAdapter: AgentRuntimeAdapter = defaultAgentRuntimeAdapter,
    private readonly forkTranscript?: CompactForkTranscript,
  ) {}
  start(
    run: Run,
    input: string,
    mcp: EnabledMcp[] = [],
    skills: RunSkill[] = [],
    validateAgent?: () => void,
    images?: AttachmentImages,
    promptMessageId?: NonNullable<SDKUserMessage['uuid']>,
  ): Promise<void> {
    const live: LiveRun = { cancellation: new AbortController(), done: Promise.resolve() };
    this.active.set(run.id, live);
    live.done = (
      run.sideChat?.mode === 'discussion'
        ? executeSideDiscussion({
            store: this.store,
            run,
            input,
            live,
            validate: validateAgent,
            images,
            promptMessageId,
            timeout: () => this.cancel(run.id, 'timeout'),
          })
        : this.execute(run, input, live, mcp, skills, validateAgent, images, promptMessageId)
    ).finally(() => this.active.delete(run.id));
    return live.done;
  }
  insert(id: string, message: LiveInput): void | Promise<void> {
    const live = this.active.get(id);
    if (!live?.insert || live.cancellation.signal.aborted)
      throw new AppError(
        'LIVE_INPUT_UNAVAILABLE',
        '当前轮尚未就绪或已经结束，消息仍在队列中。',
        409,
      );
    return live.insert(message);
  }
  hasLiveInputSlot(id: string) {
    const live = this.active.get(id);
    return Boolean(live?.insert && !live.cancellation.signal.aborted && live.hasLiveInputSlot?.());
  }
  canInsertNext(id: string) {
    return this.active.get(id)?.canInsertNext?.() === true;
  }
  canInsertNow(id: string) {
    return this.active.get(id)?.canInsertNow?.();
  }
  async controlBash(runId: string, toolId: string, action: BashControl['action']) {
    const live = this.active.get(runId);
    if (!live?.controlBash || live.cancellation.signal.aborted)
      throw new AppError('BASH_CONTROL_UNAVAILABLE', '命令所属运行已结束或尚未就绪。', 409);
    await live.controlBash(toolId, action);
  }
  async stopSubagent(runId: string, subagentId: string) {
    const live = this.active.get(runId);
    if (!live?.stopSubagent || live.cancellation.signal.aborted)
      throw new AppError('SUBAGENT_NOT_ACTIVE', '子任务已结束或无法停止。', 409);
    await live.stopSubagent(subagentId);
  }
  private cancel(id: string, reason: NonNullable<LiveRun['reason']>): void {
    const live = this.active.get(id);
    if (!live || live.reason) return;
    live.reason = reason;
    const run = this.store.update('runs', id, { status: 'stopping' });
    this.store.event(id, run.sessionId, 'run.status_changed', { status: 'stopping', reason });
    this.permissions.cancelRun(id);
    live.cancellation.abort();
  }
  stop(id: string, reason: RunCancelReason = 'user'): void {
    this.cancel(id, reason);
  }
  async shutdown(): Promise<void> {
    const tasks = [...this.active.entries()];
    for (const [id] of tasks) this.cancel(id, 'shutdown');
    await Promise.all(tasks.map(([, live]) => live.done));
    await this.mcpSessions.shutdown();
  }
  private clean(error: unknown, maxChars = 2000): string {
    const text =
      error instanceof Error ? error.message : typeof error === 'string' ? error : '执行失败。';
    return redactSecrets(text, 'diagnostic').slice(0, maxChars);
  }
  private async execute(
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
    const execCtx = resolveRunExecutionContext({ store: this.store, run, skills, native });
    const { runScope, workspaceFree, projectId, assistant, workingDirectory } = execCtx;
    if (workspaceFree && (native || run.mode !== 'readonly'))
      throw new AppError('WORKSPACE_FREE_READONLY', '无项目会话仅支持只读运行。', 403);
    const proposal = workspaceFree
      ? undefined
      : PlanProposalSdk.forRun(run, this.store, workingDirectory);
    if (proposal) skills = [];
    const session = this.store.get('sessions', run.sessionId);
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
    const planning = createRunPlanning(this.store, run, verifyCurrent, { delegate });
    let isLivePlanEditing = () => false;
    const allowed = (capability: Parameters<typeof planning.allowed>[0]) =>
      (!proposal ||
        isLivePlanEditing() ||
        capability === 'read' ||
        capability === 'search' ||
        capability === 'attachments') &&
      planning.allowed(capability);
    const verifyDispatch = async () => {
      if (run.workspacePath) await this.verifyWorkspace?.(run);
      verifyCurrent();
    };
    const { automaticSkills, skillBindings, weatherEnabled, candidates, packages } = execCtx;
    const skillCalls = new Map<string, RunSkill>();
    const sdkDirectory = join(this.store.directory, 'sdk', session.id);
    const environment = new RunEnvironment({
      native,
      sdkDirectory,
      event: (type, payload) => this.store.event(run.id, session.id, type, payload),
    });
    const { documentPaths } = environment;
    const modelId = resolveModelTarget(run.config).upstreamModelId;
    const resume = await resolveRunSdkResume({
      store: this.store,
      session,
      run,
      proposal,
      workingDirectory,
      sdkDirectory,
      forkTranscript: this.forkTranscript,
    });
    const { configKey, resumeExisting, checkpoint, historyContext, sdkSessionId, recovery } =
      resume;
    const requestTiming = new RequestTiming();
    let connection: AgentRuntimeConnection | undefined;
    const trackProcessTree =
      native || (!workspaceFree && !proposal && run.mode === 'edit' && allowed('command'));
    const processOwner = createRunProcessOwner({
      native: trackProcessTree,
      abortController: live.cancellation,
      event: (type, payload) => this.store.event(run.id, session.id, type, payload),
    });
    const { progress, mode } = createRunHarnessProgress(run, native);
    const notices = new Map<string, ProgressSignal>();
    const reconcile = new Set<string>();
    const feedbackFor = createToolFeedbackCollector({
      progress,
      notices,
      reconcile,
      onFeedback: (payload) => this.store.event(run.id, session.id, 'harness.progress', payload),
    });
    let failure: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const toolWork = new Map<Promise<unknown>, string | undefined>();
    const acceptance = new RunAcceptanceStop(
      run,
      this.store,
      this.files,
      signal,
      sdkSessionId,
      promptMessageId,
    );
    const runFiles = acceptance.publicationFiles();
    const subagents = new SubagentRun(
      run,
      sdkSessionId,
      native,
      this.store,
      (id, status, summary) => {
        toolGate.revokeForActor(id);
        finishTool(
          id,
          status === 'stopped' || status === 'interrupted' ? 'stopped' : status === 'completed',
          summary ?? (status === 'completed' ? '子任务已返回报告。' : '子任务未完成。'),
        );
      },
    );
    const toolGate = new ToolInvocationGate((id) => subagents.isActive(id));
    const writeProject = <T>(effect: () => Promise<T>) =>
      this.writes.run(verifyDispatch, effect, workingDirectory);
    const bash =
      !workspaceFree && !proposal
        ? new NativeBashTasks(sdkSessionId, (id, execution) => {
            const record = this.store.get('tools', id);
            if (record.endedAt) return;
            this.store.update('tools', id, { bashExecution: execution });
            this.store.event(run.id, session.id, 'tool.bash_updated', { toolCallId: id });
          })
        : undefined;
    const tasks = new SdkTaskCoordinator(subagents, bash);
    const createAssistant = () =>
      this.store.put('messages', {
        id: randomUUID(),
        runId: run.id,
        sessionId: run.sessionId,
        role: 'assistant',
        text: '',
        createdAt: now(),
      }).id;
    const ledger = createStoredTranscriptLedger(this.store, run);
    const presentQuestion = (question: string) =>
      ledger.recordQuestion(createAssistant(), question);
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
        this.store.get('runs', run.id).status === 'awaiting_permission',
      onInputCheckpoint: () => this.onInputCheckpoint?.(session.id),
      persistInput: (message) => {
        assistantId = ledger.recordUserInput(message.id, (transcriptOrder) => {
          this.store.put('messages', {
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
        this.store.event(run.id, session.id, 'message.delta', { messageId }),
      acknowledgeTranscriptInput: (messageId) => ledger.acknowledgeInput(messageId),
      event: (type, payload) => this.store.event(run.id, run.sessionId, type, payload),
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
      store: this.store,
      files: this.files,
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
      cleanError: (error, maxChars) => this.clean(error, maxChars),
    });
    const { mcpServers, bindingGuidance, mcpInputs, livePlan } = assembleRunTools(
      {
        run,
        projectId,
        runScope,
        listProjectNames: () => new Map(this.store.list('projects').map((p) => [p.id, p.name])),
        workingDirectory,
        native,
        automaticApproval: () => this.store.get('runs', run.id).approvalMode === 'automatic',
        getCurrentRun: () => this.store.get('runs', run.id),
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
        cleanError: (error) => this.clean(error, Infinity),
        pagedOutputIds,
        updatePlan: planning.updatePlan,
        requestClarification: (question, sdkPromptId) =>
          acceptance.requestClarification(question, sdkPromptId, presentQuestion),
        getTool: (id) => this.store.get('tools', id),
        listSessionUiTools: () =>
          this.store.list('tools').filter((t) => t.sessionId === session.id),
        getExtension: (id) => this.store.get('extensions', id),
        event: (type, payload) => this.store.event(run.id, session.id, type, payload),
        hasActiveUiClient: () => this.store.events.listenerCount('sse.client') > 0,
        isPluginEnabled: (pluginId, targetProjectId = projectId) => {
          const external = this.store.plugins.listInstalled().map(toRuntimePluginManifest);
          const manifest = findPluginManifest(pluginId, external);
          if (!manifest) return false;
          return isPluginEnabled(manifest, this.store.plugins.readPreferences(), targetProjectId);
        },
        ...(() => {
          const base = {
            repo: this.store.plugins,
            transaction: <T>(w: () => T) => this.store.transaction(w),
            emitEvent: this.store.event.bind(this.store),
          };
          const pluginLifecycle = this.pluginLifecycle ?? createPluginLifecycleService(base);
          const pluginStorage =
            this.pluginStorage ??
            createPluginStorageService({ ...base, lifecycle: pluginLifecycle });
          return {
            pluginLifecycle,
            pluginStorage,
            pluginWorkerHost: this.pluginWorkerHost,
            lsp: this.lsp,
            terminals: this.terminals,
          };
        })(),
        approve: (operation, scope) =>
          this.permissions.request(run, workingDirectory, operation, scope),
        writeProject,
        artifacts: runFiles,
        browserAccess: this.browserAccess,
        mcp,
        mcpSessions: this.mcpSessions,
        skillBindings,
        readSkillBindings: (id) =>
          projectId ? readSkillToolBindings(this.store, projectId, id) : [],
        weatherEnabled,
        packages,
        storage: this.store.directory,
        executePackage: (options) =>
          executeSkillPackage({ ...options, run, storage: this.store.directory, files: runFiles }),
        schedules: this.schedules,
        tickets: this.tickets,
        branchOrchestration: this.branchOrchestration,
      },
      proposal &&
        run.livePlan && {
          proposal,
          store: this.store,
          sdkSessionId,
          getConnection: () => connection,
          cancellation: live.cancellation,
          capability: planning.allowed,
        },
    );
    if (livePlan) isLivePlanEditing = () => livePlan.isEditing;
    if (bindingGuidance.length)
      this.store.event(run.id, session.id, 'skill.tools_resolved', { entries: bindingGuidance });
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
    const cwd = workingDirectory;
    const pluginHooks = createPluginRunHooks(this, run, session.id, projectId, workspaceFree, cwd);
    try {
      if (resume.startupError) throw resume.startupError;
      signal.throwIfAborted();
      if (run.workspacePath) await this.verifyWorkspace?.(run);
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
                file: (id) => this.files.attachmentFile(id, session.id),
                clean: (error) => this.clean(error),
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
        store: this.store,
        files: this.files,
        documentPaths,
        candidates,
        skillCalls,
        verifyWorkspace: this.verifyWorkspace,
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
        cleanError: (error, maxChars) => this.clean(error, maxChars),
      });
      verifyCurrent();
      ledger.startFlushing();
      this.store.update('runs', run.id, { status: 'running', startedAt: now() });
      this.store.event(run.id, run.sessionId, 'run.status_changed', { status: 'running' });
      const controlledCanUseTool =
        !native && !workspaceFree
          ? createControlledCanUseTool({
              run,
              workingDirectory,
              runSignal: signal,
              permissions: this.permissions,
              appToolId,
              branchSignal: (aid) => {
                const a = subagents.actor(aid);
                return a ? subagents.branchSignal(a.id) : undefined;
              },
              finishTool,
              cleanError: (e) => this.clean(e),
              allowed,
              isEditMode: () => this.store.get('runs', run.id).mode === 'edit',
              verifyDispatch,
            })
          : undefined;
      connection = this.runtimeAdapter.start({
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
        timer = setTimeout(() => this.cancel(run.id, 'timeout'), run.config.timeoutMs);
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
              ? withSideChatSeed(this.store.sideChats.get(session.id), historyContext)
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
      ({ failure } = await this.runtimeAdapter.consume({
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
        store: this.store,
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
        cleanError: (error, maxChars) => this.clean(error, maxChars),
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
      failure = this.clean(error);
      if (!signal.aborted) {
        if (connection)
          ledger.recordNotice('sdk-stream-error', (position) => ({
            ...position,
            kind: 'api_error',
            code: 'stream_error',
          }));
        this.store.event(run.id, session.id, 'sdk.error', {
          stage: connection ? 'stream' : 'startup',
          code: isErrnoException(error) ? (error.code ?? null) : null,
        });
      }
    } finally {
      const streamEnded = performance.now();
      livePlan?.closeSdkHooks();
      live.stopSubagent = undefined;
      live.controlBash = undefined;
      live.canInsertNext = undefined;
      live.canInsertNow = undefined;
      // Block new approvals and queued writes whenever the SDK can no longer consume their results.
      turn.onClosing();
      acceptance.close();
      const finalResult = turn.result;
      if (!finalResult || toolWork.size || subagents.active || bash?.hasDeferredReceipt)
        live.cancellation.abort();
      // Release the queue claim before canceling approvals and flushing the last transcript changes.
      turn.releaseUnconfirmedInput();
      clearTimeout(timer);
      this.permissions.cancelRun(run.id);
      ledger.dispose();
      turn.dispose();
      connection?.close();
      const { cleanupUncertain, failure: processFailure } = await processOwner
        .cleanup()
        .catch((err) => ({ cleanupUncertain: true, failure: this.clean(err) }));
      if (processFailure !== undefined) failure = processFailure;
      const timing = await environment
        .dispose(async (spans) => {
          await Promise.allSettled([...toolWork.keys()]);
          return requestTiming.finish(streamEnded, spans?.requests, spans?.omitted);
        })
        .catch(() => ({ records: [], omitted: 0 }));
      toolGate.clear();
      subagents.close(
        live.reason === 'user' ? 'stopped' : 'interrupted',
        failure ?? '父运行结束，子任务已清理。',
      );
      failure = livePlan?.failure ?? failure;
      livePlan?.end();
      await proposal?.dispose().catch(() => undefined);
      if (
        !proposal &&
        turn.wasInitialized &&
        (!finalResult ||
          (trackProcessTree && (live.reason || cleanupUncertain)) ||
          bash?.hasDeferredReceipt)
      )
        this.store.update('sessions', session.id, { sdkCostTotal: undefined, sdkConfigKey: undefined });
      const { status, reason, error } = resolveRunOutcome({
        cleanupUncertain,
        cancelReason: live.reason,
        hasFinalResult: Boolean(finalResult),
        failure,
      });
      if (!proposal && status === 'completed' && finalResult?.subtype === 'success')
        saveCompletedRunAnchors({
          store: this.store,
          run,
          sdkSessionId: finalResult.session_id,
          configKey,
          turns: completedTurns,
        });
      this.store.transaction(() => {
        this.store.update('runs', run.id, {
          ...ledger.finalizeRun(finalResult),
          ...(proposal &&
            (status !== 'completed' || !proposal.handoffAcknowledged) && { proposal: undefined }),
          ...(timing.records.length > 0 && { requestTiming: timing }),
          status,
          endedAt: now(),
          reason,
          error,
        });
        finalizeUnfinishedRunTools(this.store, run.id, {
          onBashTool: (item) => finishTool(item.id, 'unknown', ''),
        });
        this.store.update('sessions', session.id, { updatedAt: now() });
        this.store.event(run.id, session.id, 'run.finished', {
          status,
          reason,
          fromChannel: Boolean(run.channelRouteRevision),
          promptPreview: run.prompt.split('\n')[0]?.trim().slice(0, 80) ?? '',
        });
      });
      pluginHooks?.onRunCompleted({ status, reason, error });
    }
  }
}
