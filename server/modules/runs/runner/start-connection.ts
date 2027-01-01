/**
 * @file 构造单次运行所需的运行时工具权限、系统提示词与 SDK 连接启动参数，并入队首轮提示词。
 * @implementation 装配普通主会话团队工具，保留提案调查快照，并区分可被插话释放的团队等待。
 * @updated 2027-01-02T16:10:00+08:00
 */
import type { LearningState } from '#shared/memory/learning.js';
import type { PersonalMemory } from '#shared/memory/personal.js';
import { selectPersonalMemory, createPersonalMemoryService } from '#server/modules/memory/index.js';
import { matchReasonSchema } from '#shared/run/memory.js';
import { randomUUID } from 'node:crypto';
import type { HookCallback, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { workspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { now, type Run } from '#shared/types.js';
import { nativeSdkOptions, projectInstructionContext } from '#server/infra/agent/native-harness.js';
import type { SubagentRun } from '#server/infra/agent/subagent-run.js';
import type { createPluginRunHooks } from '#server/modules/plugins/index.js';
import { teamGuidance } from '../mcp-tools/index.js';
import type { assembleRunTools } from '../plan/live-sdk.js';
import type { createRunPlanning } from '../plan/planning.js';
import type { PlanProposalSdk } from '../plan/proposal-sdk.js';
import { buildInitialPrompt, type RunEnvironment } from '../run-environment.js';
import { systemPromptForRun } from '../run-execution-scope.js';
import { createStoredTranscriptLedger } from '../run-transcript-ledger.js';
import type { AgentRuntimeAdapter, AgentRuntimeConnection } from '../sdk/runtime-adapter.js';
import type { SdkTaskCoordinator } from '../sdk/task-coordinator.js';
import { buildRunSdkToolOptions } from '../sdk/tool-options.js';
import { LiveTurnCoordinator, type AttachmentImages } from '../sdk/turn-coordinator.js';
import { withSideChatSeed, verifiedSideChatInput } from '../side-chat/policy.js';
import type { CompletedTurnAnchor } from './compact-resume.js';
import type { AgentRunContext, LiveRun } from './types.js';

type RunToolsAssembly = ReturnType<typeof assembleRunTools>;
type RunPlanning = ReturnType<typeof createRunPlanning>;
type PluginRunHooks = ReturnType<typeof createPluginRunHooks>;

export function bindRunMemory(
  store: AgentRunContext['store'],
  runId: string,
  projectId: string | null,
  learning?: AgentRunContext['learning'],
  experience?: AgentRunContext['experience'],
) {
  return {
    experience,
    readLearning: projectId ? () => store.repos.memoryLearning.read(projectId) : undefined,
    observe:
      projectId && learning
        ? (run: Run, messageId: string, signal: AbortSignal) => {
            const { prompt: text, sessionId: session, id, createdAt } = run;
            const current = () => {
              const origin = store.get('sessions', session);
              const message = store.get('messages', messageId);
              return (
                id === runId &&
                projectId === run.projectId &&
                origin.projectId === projectId &&
                origin.status === 'active' &&
                !origin.memoryDisabled &&
                !origin.fork &&
                !origin.origin &&
                !origin.inheritedMessages?.length &&
                !origin.agentRevisionId &&
                message.role === 'user' &&
                message.runId === id &&
                message.sessionId === session &&
                message.text === text &&
                message.createdAt === createdAt
              );
            };
            setImmediate(() => {
              void learning.observe(
                projectId,
                { text, session, created: Date.parse(createdAt), current },
                signal,
              );
            });
          }
        : undefined,
    readPersonal: projectId ? () => createPersonalMemoryService(store).read(projectId) : undefined,
    recordMemory: (memoryTrace: NonNullable<Run['memoryTrace']>) =>
      store.update('runs', runId, { memoryTrace }),
  };
}

export async function startRunRuntimeSession(params: {
  runtimeAdapter: AgentRuntimeAdapter;
  run: Run;
  sessionId: string;
  sdkSessionId: string;
  workingDirectory: string;
  modelId: string;
  native: boolean;
  workspaceFree: boolean;
  delegate: boolean;
  delegation?: ReturnType<SubagentRun['bindDelegation']>;
  resumeExisting: boolean;
  allowed: (cap: 'read' | 'search' | 'write' | 'command' | 'attachments') => boolean;
  documentPathsSize: number;
  exploreTools: string[];
  workerTools: string[];
  skillCandidates: string[];
  plugins: Parameters<typeof buildRunSdkToolOptions>[0]['plugins'];
  mcpServers: Parameters<typeof buildRunSdkToolOptions>[0]['mcpServers'];
  deferredMcpTools?: boolean;
  planning: RunPlanning;
  controlledCanUseTool?: Parameters<typeof buildRunSdkToolOptions>[0]['canUseTool'];
  proposal?: PlanProposalSdk;
  mcpInputs: RunToolsAssembly['mcpInputs'];
  matchesToolGate: (
    ticket: unknown,
    name: string,
    args: Record<string, unknown>,
    useId: string,
  ) => boolean;
  verifyCurrent: () => void;
  verifyDispatch: () => Promise<void>;
  livePlan?: RunToolsAssembly['livePlan'];
  liveCancellation: AbortController;
  env: Record<string, string | undefined>;
  assistant: Parameters<typeof systemPromptForRun>[0]['assistant'];
  hooks: Record<string, unknown>;
  acceptanceHooks: { UserPromptSubmit?: unknown; Stop?: { hooks: HookCallback[] }[] } & Record<
    string,
    unknown
  >;
  teamStopHook?: HookCallback;
  spawnClaudeCodeProcess: Parameters<AgentRuntimeAdapter['start']>[0]['spawnClaudeCodeProcess'];
  turn: LiveTurnCoordinator;
  onTimeout: () => void;
  pluginHooks?: PluginRunHooks;
  experience?: AgentRunContext['experience'];
  readLearning?: () => LearningState | null;
  observe?: ReturnType<typeof bindRunMemory>['observe'];
  readPersonal?: () => PersonalMemory;
  recordMemory?: (trace: NonNullable<Run['memoryTrace']>) => void;
  signal: AbortSignal;
  inputText: string;
  hasSelectedSkill: boolean;
  checkpoint: Parameters<typeof buildInitialPrompt>[0]['checkpoint'];
  recovery?: { runs?: Parameters<PlanProposalSdk['withPreviousDraft']>[1] };
  sideChatSeed?: Parameters<typeof withSideChatSeed>[0];
  historyContext: string;
  packageNames: string[];
  nativePackagePaths: ReturnType<RunEnvironment['nativePackagePaths']>;
  weatherEnabled: boolean;
  bindingGuidance: Parameters<typeof buildInitialPrompt>[0]['bindingGuidance'];
  attachmentGuidance: Parameters<typeof buildInitialPrompt>[0]['attachmentGuidance'];
  images?: AttachmentImages;
  promptMessageId?: NonNullable<SDKUserMessage['uuid']>;
}): Promise<{ connection: AgentRuntimeConnection; timer?: ReturnType<typeof setTimeout> }> {
  const {
    runtimeAdapter,
    run,
    sdkSessionId,
    workingDirectory,
    modelId,
    native,
    workspaceFree,
    delegate,
    resumeExisting,
    allowed,
    documentPathsSize,
    exploreTools,
    workerTools,
    skillCandidates,
    plugins,
    mcpServers,
    deferredMcpTools,
    planning,
    controlledCanUseTool,
    proposal,
    mcpInputs,
    matchesToolGate,
    verifyCurrent,
    verifyDispatch,
    livePlan,
    liveCancellation,
    env,
    assistant,
    hooks,
    acceptanceHooks,
    spawnClaudeCodeProcess,
    turn,
    onTimeout,
    pluginHooks,
    signal,
    inputText,
    hasSelectedSkill,
    checkpoint,
    recovery,
    sideChatSeed,
    historyContext,
    packageNames,
    nativePackagePaths,
    weatherEnabled,
    bindingGuidance,
    attachmentGuidance,
    images,
    promptMessageId,
  } = params;

  const { delegation } = params;
  const planGuidance = [
    planning.planGuidance,
    params.teamStopHook && teamGuidance,
    delegation?.automatic.length &&
      `本轮可自主调用的已授权项目只读角色：${delegation.automatic.join('、')}。根据用途选择合适的角色，用户要求分配或委派任务时优先使用匹配的项目角色，通过 Agent 的 subagent_type 精确指定，仅传必要目标和范围。无需用户点名。不得用内置角色或自行读取冒充委派，必须依据实际回执答复。无关任务不必派发。`,
    delegation?.requested.length &&
      `本轮用户点名以下子代理，调用 Agent 时 subagent_type 必须精确匹配：${delegation.requested.join('、')}。相互独立的只读目标应在同一条助手回复中发出多条 Agent 工具调用；有依赖或写入范围重叠的目标按顺序派发。每条调用只发送当前任务、范围和验收要求，不传聊天历史或其他子任务的提示。以各自实际返回的报告为准，未启动须明确说明未派发，不得由父会话或其他角色冒充。`,
    delegation &&
      delegation.requested.length > 1 &&
      run.mode === 'readonly' &&
      '<use_parallel_tool_calls>For independent read-only targets, make all foreground Agent calls in a SINGLE assistant response. Do not wait for one result before sending the other. Keep dependent tasks sequential.</use_parallel_tool_calls>',
    delegation?.unavailable.length &&
      `本轮点名但不可用：${delegation.unavailable.join('、')}。请逐一说明未派发，禁止替代或冒充。`,
  ]
    .filter(Boolean)
    .join('\n');
  const connection = runtimeAdapter.start({
    prompt: run.sideChat ? verifiedSideChatInput(turn.input, verifyCurrent) : turn.input,
    cwd: workingDirectory,
    model: modelId,
    effort: run.config.effort,
    toolOptions: buildRunSdkToolOptions({
      native,
      read: !workspaceFree && (allowed('read') || documentPathsSize > 0),
      glob: !workspaceFree && allowed('read'),
      search: !workspaceFree && allowed('search'),
      write: !workspaceFree && run.mode === 'edit' && allowed('write'),
      command: !workspaceFree && run.mode === 'edit' && allowed('command'),
      workspaceFree,
      delegate,
      dynamicAgents: delegation?.dynamicAgents,
      exploreTools,
      workerTools,
      skills: skillCandidates,
      plugins,
      mcpServers,
      deferredMcpTools,
      planning,
      canUseTool: controlledCanUseTool,
      investigation: proposal?.investigation,
      proposalPermission: proposal?.canUseTool({
        mcpInputs,
        matches: matchesToolGate,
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
    abortController: livePlan?.sdkCancellation ?? liveCancellation,
    systemPrompt: proposal
      ? undefined
      : systemPromptForRun({
          workspaceFree,
          workspaceFreeToolPolicy: workspaceFreeToolPolicy(run),
          approvalMode: run.approvalMode,
          delegate,
          planGuidance,
          assistant,
        }),
    ...(native ? { nativeOptions: nativeSdkOptions(planGuidance) } : {}),
    hooks: (proposal
      ? {
          ...hooks,
          PostToolBatch: livePlan?.postBatch,
          UserPromptSubmit: acceptanceHooks.UserPromptSubmit,
        }
      : {
          ...hooks,
          ...acceptanceHooks,
          ...(params.teamStopHook && {
            Stop: [...(acceptanceHooks.Stop ?? []), { hooks: [params.teamStopHook] }],
          }),
        }) as Parameters<AgentRuntimeAdapter['start']>[0]['hooks'],
    spawnClaudeCodeProcess,
  });

  const timer = run.config.limitExecution ? setTimeout(onTimeout, run.config.timeoutMs) : undefined;
  const loadRules = !resumeExisting && !workspaceFree && !proposal && !run.sideChat;
  const projectInstructions = loadRules ? projectInstructionContext(workingDirectory) : '';
  let trace: Run['memoryTrace'];
  let projectMemory = '';
  const eligible =
    !run.retryOf &&
    !run.purpose &&
    !run.scheduleMeta &&
    !run.sideChat &&
    !run.literalInitialPrompt &&
    !run.channelRouteRevision &&
    !run.agent &&
    !run.advisor &&
    !run.attachmentIds.length &&
    !run.contextPaths.length &&
    !run.extensions?.length &&
    !hasSelectedSkill &&
    run.prompt === inputText;
  let learning: LearningState | null | undefined;
  if (
    !signal.aborted &&
    !workspaceFree &&
    !proposal &&
    !run.memoryDisabled &&
    !run.purpose &&
    !run.scheduleMeta &&
    !run.channelRouteRevision &&
    !run.sideChat
  ) {
    try {
      learning = params.readLearning?.();
    } catch {
      /* Skip unavailable optional storage. */
    }
  }
  const observe = Boolean(learning?.route && eligible && promptMessageId && params.observe);
  const pluginPromptContext = await pluginHooks?.beforePromptAssemble(
    {
      inputText,
      resumeExisting,
      projectInstructions,
      taskText: run.prompt,
      learn: eligible && !learning?.route,
      onMemory: (value, included) => {
        projectMemory = included ?? '';
        trace = value;
      },
    },
    signal,
  );
  const context = {
    run,
    task: run.prompt,
    projectMemory,
    projectRules: () =>
      loadRules ? projectInstructions : projectInstructionContext(workingDirectory),
  };
  const local = learning;
  const learned = local?.choices.length
    ? selectPersonalMemory({
        ...context,
        project: true,
        read: () => ({
          choices: local.choices,
          revision: local.version,
          projectRevision: 0,
          enabled: true,
        }),
      })
    : undefined;
  const personal =
    params.readPersonal && !signal.aborted && !workspaceFree && !proposal
      ? selectPersonalMemory({ ...context, read: params.readPersonal, overrides: local?.choices })
      : undefined;
  if (learned)
    trace = {
      ...(trace ?? { status: 'checked', entries: [], omitted: 0, sdkRead: false }),
      learned: learned.trace,
    };
  if (personal) {
    trace = {
      ...(trace ?? { status: 'checked', entries: [], omitted: 0, sdkRead: false }),
      personal: personal.trace,
    };
  }
  const experience =
    !signal.aborted && !workspaceFree && !proposal && !run.memoryDisabled && params.experience
      ? await params.experience.recall(run, signal)
      : undefined;
  if (experience)
    trace = {
      ...(trace ?? { status: 'checked', entries: [], omitted: 0, sdkRead: false }),
      experience: experience.id,
    };
  const record = (sdkRead: boolean) => {
    if (trace && !signal.aborted) {
      try {
        params.recordMemory?.({ ...trace, sdkRead });
      } catch {
        /* A diagnostic write must not interrupt the SDK input stream. */
      }
    }
  };
  const included =
    experience?.body ||
    learned?.body ||
    personal?.body ||
    trace?.status === 'legacy' ||
    trace?.entries.some(({ reason }) => matchReasonSchema.safeParse(reason).success);
  turn.enqueueInitialPrompt(
    buildInitialPrompt({
      personalContext:
        [experience?.body, learned?.body, personal?.body].filter(Boolean).join('\n') || undefined,
      pluginPromptContext,
      native,
      mode: run.mode,
      purpose: run.purpose,
      selectedSkill: !proposal && hasSelectedSkill,
      projectInstructions,
      checkpoint,
      historyContext:
        recovery && run.sideChat
          ? withSideChatSeed(sideChatSeed, historyContext)
          : proposal
            ? proposal.withPreviousDraft(historyContext, recovery?.runs)
            : historyContext,
      packageNames,
      nativePackagePaths,
      weatherEnabled,
      bindingGuidance,
      attachmentGuidance,
      inputText,
    }),
    images,
    promptMessageId,
    run.literalInitialPrompt,
    included || observe
      ? () => {
          if (included) record(true);
          if (observe && promptMessageId && !signal.aborted)
            params.observe?.(run, promptMessageId, signal);
        }
      : undefined,
  );
  record(false);

  return { connection, timer };
}

export function createRunTurnState(params: {
  store: AgentRunContext['store'];
  run: Run;
  sessionId: string;
  sdkSessionId: string;
  promptMessageId?: NonNullable<SDKUserMessage['uuid']>;
  native: boolean;
  proposal: boolean;
  signal: AbortSignal;
  live: LiveRun;
  tasks: SdkTaskCoordinator;
  subagents: Pick<SubagentRun, 'active' | 'endDelegationTurn'>;
  toolWork: Map<Promise<unknown>, string | undefined>;
  onInputCheckpoint?: (sessionId: string) => void;
  replaceAcceptanceInput: (text: string, messageId: string) => void;
}) {
  const {
    store,
    run,
    sessionId,
    sdkSessionId,
    promptMessageId,
    native,
    proposal,
    signal,
    live,
    tasks,
    subagents,
    toolWork,
    onInputCheckpoint,
    replaceAcceptanceInput,
  } = params;

  const createAssistant = () =>
    store.put('messages', {
      id: randomUUID(),
      runId: run.id,
      sessionId: run.sessionId,
      role: 'assistant',
      text: '',
      createdAt: now(),
    }).id;
  const ledger = createStoredTranscriptLedger(store, run);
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
      [...toolWork].some(
        ([work, subagentId]) => (!native || !subagentId) && !tasks.isTeamWaitWork(work),
      ) ||
      store.get('runs', run.id).status === 'awaiting_permission',
    hasTeamWait: () => tasks.hasTeamWait,
    teamWaitCheckpoint: () => tasks.teamWaitCheckpoint(),
    onInputCheckpoint: () => onInputCheckpoint?.(sessionId),
    persistInput: (message) => {
      subagents.endDelegationTurn();
      assistantId = ledger.recordUserInput(message.id, (transcriptOrder) => {
        store.put('messages', {
          id: message.id,
          runId: run.id,
          sessionId,
          role: 'user',
          text: message.text,
          createdAt: now(),
          transcriptOrder,
        });
        return createAssistant();
      });
      completedTurns.push({ promptMessageId: message.id, assistantId });
      replaceAcceptanceInput(message.text, message.id);
    },
    publishInput: (messageId) => store.event(run.id, sessionId, 'message.delta', { messageId }),
    acknowledgeTranscriptInput: (messageId) => ledger.acknowledgeInput(messageId),
    event: (type, payload) => store.event(run.id, run.sessionId, type, payload),
  });
  live.hasLiveInputSlot = () => turn.hasLiveInputSlot();
  return {
    ledger,
    presentQuestion,
    completedTurns,
    turn,
    getAssistantId: () => assistantId,
  };
}
