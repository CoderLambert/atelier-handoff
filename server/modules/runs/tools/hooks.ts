/**
 * @file 构造 Claude SDK 工具调用和回执钩子。
 * @implementation 分离动态角色附件授权与项目读取；签发工具前复核 Profile 与提案阶段，内置任务保留父级授权。
 * @updated 2027-01-02T00:57:40+08:00
 */
import { collaborationNames } from '../mcp-tools/collaboration/policy.js';
import { taskPlanSteps } from '../plan/guidance.js';
import { isSdkTaskGraphTool, type RunTaskGraph } from '../plan/task-graph.js';
import { documentAccess } from './document-access.js';
import type { HookCallback } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  AppError,
  type AgentCapability,
  type Run,
  type Step,
  type ToolCall,
} from '#shared/types.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import { validateControlledSearchArgs } from '#server/infra/attachments/files.js';
import type { BashTaskReceipt, NativeBashTasks } from '#server/infra/agent/native-bash.js';
import { nativeWorkTools } from '#server/infra/agent/native-harness.js';
import {
  createProjectRuleInjector,
  type ProjectRuleInjector,
} from '#server/infra/agent/project-rules.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import type { Store } from '#server/store.js';
import type { SubagentRun } from '#server/infra/agent/subagent-run.js';
import {
  bashLogNotice,
  inlineOutputLimit,
  nativeOutputReplacement,
  outputPointer,
} from '#server/infra/tools/output-context.js';
import type { LiveTurnCoordinator } from '../sdk/turn-coordinator.js';
import type { PlanProposalSdk } from '../plan/proposal-sdk.js';
import type { ParseMcpInput } from '../mcp-tools/types.js';
import { validateDraftInput } from '../mcp-tools/subagent-preview.js';
import type { RunTranscriptLedger } from '../run-transcript-ledger.js';
import { validateControlledWriteInput } from '../sdk/controlled-approval.js';
import type {
  PluginAgentHookRunContext,
  PluginAgentHooksDispatcher,
} from '#server/modules/plugins/index.js';
import { createAstPostEditInspector } from '#server/modules/ast-rules/index.js';
import type { AstPostEditInspector } from '#server/modules/ast-rules/index.js';
import type { ToolInvocationGate } from './invocation-gate.js';

export interface RunToolHooksDeps {
  run: Run;
  projectId: string;
  sessionId: string;
  workingDirectory: string;
  native: boolean;
  delegate: boolean;
  sdkSessionId: string;
  signal: AbortSignal;
  store: Store;
  files: FileRecords;
  documentPaths: ReadonlyMap<string, string>;
  candidates: Map<string, RunSkill>;
  skillCalls: Map<string, RunSkill>;
  verifyWorkspace?: (run: Run) => Promise<void>;
  verifyCurrent: () => void;
  taskGraph?: RunTaskGraph;
  updatePlan(plan: Step[], options?: { syncGraph?: boolean }): void;
  allowed: (capability: AgentCapability) => boolean;
  subagents: SubagentRun;
  bash?: NativeBashTasks;
  turn: LiveTurnCoordinator;
  ledger: RunTranscriptLedger;
  toolGate: ToolInvocationGate;
  mcpInputs: ReadonlyMap<string, ParseMcpInput>;
  proposal?: PlanProposalSdk;
  isLivePlanEditing?: () => boolean;
  exploreTools: string[];
  workerTools: string[];
  pagedOutputIds: Set<string>;
  projectRules?: ProjectRuleInjector;
  astPostEdit?: AstPostEditInspector;
  appToolId: (id: string, agentId?: string) => string;
  createTool: (
    id: string,
    name: string,
    args: unknown,
    subagentId?: string,
    useId?: string,
    sdkActorId?: string,
  ) => ToolCall;
  finishTool: (
    id: string,
    ok: boolean | 'stopped' | 'unknown',
    output: string,
    bashLog?: ToolCall['bashLog'],
  ) => ToolCall | undefined;
  finishWithBashLog: (
    id: string,
    useId: string,
    response: unknown,
    raw: string,
    hookSession: string,
    outcome: true | 'stopped',
  ) => Promise<ToolCall | undefined>;
  finishBashTask: (task: BashTaskReceipt) => Promise<void>;
  pluginAgentHooks?: PluginAgentHooksDispatcher;
  pluginHookContext?: PluginAgentHookRunContext;
  feedbackFor: (id: string) => string | undefined;
  cleanError: (error: unknown, maxChars?: number) => string;
}

export function createRunToolHooks(deps: RunToolHooksDeps) {
  const {
    run,
    projectId,
    sessionId,
    workingDirectory,
    native,
    delegate,
    sdkSessionId,
    signal,
    store,
    candidates,
    skillCalls,
    verifyWorkspace,
    verifyCurrent,
    taskGraph,
    updatePlan,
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
    projectRules: explicitProjectRules,
    astPostEdit: explicitAstPostEdit,
    appToolId,
    createTool,
    finishTool,
    finishWithBashLog,
    finishBashTask,
    pluginAgentHooks,
    pluginHookContext,
    feedbackFor,
    cleanError,
  } = deps;

  const effectivePluginHookContext: PluginAgentHookRunContext | undefined = pluginHookContext
    ? pluginHookContext.workspacePath
      ? pluginHookContext
      : { ...pluginHookContext, workspacePath: workingDirectory }
    : undefined;

  const documents = documentAccess(deps);
  const hasRules = Boolean(projectId && !proposal && !run.sideChat);
  const projectRules =
    explicitProjectRules ?? (hasRules ? createProjectRuleInjector(workingDirectory) : undefined);
  const astPostEdit =
    explicitAstPostEdit ?? (hasRules ? createAstPostEditInspector(workingDirectory) : undefined);

  const preTool: HookCallback = async (event) => {
    const decision = (
      permissionDecision: 'allow' | 'deny' | 'ask',
      permissionDecisionReason: string,
      updatedInput?: Record<string, unknown>,
    ) => ({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse' as const,
        permissionDecision,
        permissionDecisionReason,
        updatedInput,
      },
    });
    try {
      signal.throwIfAborted();
      if (event.hook_event_name !== 'PreToolUse') return {};
      if (run.workspacePath) await verifyWorkspace?.(run);
      verifyCurrent();
      const { atelierTicket: _untrustedTicket, ...args } = z
        .record(z.string(), z.unknown())
        .parse(event.tool_input);
      const editing = proposal && isLivePlanEditing?.();
      const investigation = proposal?.checkInvestigation(event, args, native || !!editing);
      const previewDraft = event.tool_name === 'mcp__atelier__preview_subagent';
      if (previewDraft) {
        if (event.agent_id || !mcpInputs.has(event.tool_name)) throw new Error('工具未开放。');
        validateDraftInput(args, projectId, run.mode);
      }
      // Defer native plan-only tools, without recording their private draft inputs/outputs.
      if (
        proposal &&
        !editing &&
        !investigation &&
        (await proposal.deferNative(event, args, sdkSessionId))
      )
        return {};
      const id = appToolId(event.tool_use_id, event.agent_id);
      if (
        collaborationNames.some((name) => event.tool_name === 'mcp__atelier__' + name) &&
        (event.agent_id !== undefined || event.session_id !== sdkSessionId)
      )
        throw new AppError('COLLABORATION_DENIED', '协作工具仅允许当前主会话使用。', 403);
      if (
        (event.agent_id !== undefined || event.tool_name === 'Agent') &&
        event.session_id !== sdkSessionId
      )
        throw new Error('子任务会话不匹配。');
      const actor =
        event.agent_id !== undefined
          ? subagents.actor(event.agent_id, event.agent_type)
          : undefined;
      const branch = actor && subagents.ensureBranchSignal(actor.id);
      branch?.throwIfAborted();
      if (actor) {
        const tools = actor.tools ?? (actor.kind === 'explore' ? exploreTools : workerTools);
        if (!tools.includes(event.tool_name) || event.tool_name === 'ToolSearch')
          throw new Error('子任务未获此工具权限。');
      }
      if (
        pluginAgentHooks &&
        effectivePluginHookContext &&
        !event.agent_id &&
        event.tool_name !== 'Agent' &&
        event.tool_name !== 'ToolSearch'
      ) {
        const pluginDecision = await pluginAgentHooks.runBeforeToolCall(
          effectivePluginHookContext,
          {
            toolName: event.tool_name,
            toolInput: args,
            toolCallId: event.tool_use_id,
            agentId: event.agent_id,
          },
          signal,
        );
        signal.throwIfAborted();
        if (pluginDecision.action === 'deny') {
          throw new AppError('PLUGIN_HOOK_DENIED', pluginDecision.reason, 403);
        }
      }
      if (event.tool_name === 'Agent') {
        if ((!delegate && !investigation) || actor) throw new Error('本轮未开放此委派。');
        const request = subagents.reserve(id, event.tool_use_id, args);
        createTool(
          id,
          'Agent',
          { description: request.description, subagent_type: request.subagent_type },
          undefined,
          event.tool_use_id,
        );
        return decision('allow', '允许本轮本地子代理任务。', request);
      }
      const dynamic = actor?.tools !== undefined;
      if (event.tool_name === 'Read') {
        await documents.read(args.file_path, {
          dynamic,
          attachments: !investigation && (!dynamic || actor.attachments === true),
        });
        signal.throwIfAborted();
      } else if (event.tool_name === 'Glob' || event.tool_name === 'Grep') {
        if (!native) {
          if (!allowed(event.tool_name === 'Glob' ? 'read' : 'search'))
            throw new Error('工具未开放。');
          await validateControlledSearchArgs(workingDirectory, event.tool_name, args);
          if (investigation && event.tool_name === 'Grep')
            await investigation.verifyGrep(args.path);
        }
        if (dynamic) await documents.excludeSearch(args.path);
        signal.throwIfAborted();
      } else if (event.tool_name === 'TodoWrite') {
        if (!allowed('plan') || taskGraph) throw new Error('工具未开放。');
        taskPlanSteps.parse(args.todos);
      } else if (isSdkTaskGraphTool(event.tool_name)) {
        if (!allowed('plan') || !taskGraph) throw new Error('工具未开放。');
        if (actor && event.tool_name === 'TaskCreate') throw new Error('子任务未获此工具权限。');
        taskGraph.validateInput(event.tool_name, args);
      } else if (event.tool_name === 'Skill') {
        const skill = typeof args.skill === 'string' ? candidates.get(args.skill) : undefined;
        if (event.agent_id || !skill) throw new Error('该 Skill 不在本轮自动调用名单中。');
        skillCalls.set(id, skill);
      } else if (event.tool_name === 'Write' || event.tool_name === 'Edit') {
        if (!native) {
          const currentRun = store.get('runs', run.id);
          if (currentRun.mode !== 'edit' || !allowed('write')) throw new Error('工具未开放。');
          await validateControlledWriteInput(workingDirectory, event.tool_name, args);
          signal.throwIfAborted();
        }
        await astPostEdit?.captureBeforeWrite(event);
      } else if (event.tool_name === 'Bash') {
        if (!native) {
          const currentRun = store.get('runs', run.id);
          if (currentRun.mode !== 'edit' || !allowed('command')) throw new Error('工具未开放。');
          if (typeof args.command !== 'string' || !args.command.trim())
            throw new AppError('INVALID_INPUT', 'Bash 缺少有效的 command 参数。');
          signal.throwIfAborted();
        }
      } else if (event.tool_name === 'TaskStop') {
        if (!bash?.authorizesStop(args, actor?.id))
          throw new AppError('BASH_CONTROL_UNAVAILABLE', '任务不属于本轮可停止的 Bash 命令。', 409);
      } else if (event.tool_name === 'ToolSearch') {
        // Read-only SDK tool discovery for deferred MCP tools.
      } else if (
        !(native && nativeWorkTools.includes(event.tool_name)) &&
        !mcpInputs.has(event.tool_name)
      )
        throw new Error('工具未开放。');
      branch?.throwIfAborted();
      // Path validation can yield while a Profile is being archived or revised.
      if (dynamic && event.agent_id) subagents.actor(event.agent_id, event.agent_type);
      investigation?.check(event, args);
      const parseMcpInput = mcpInputs.get(event.tool_name);
      const ticketArgs = parseMcpInput?.(args);
      createTool(
        id,
        event.tool_name,
        previewDraft
          ? { name: args.name, scope: args.scope ?? 'project' }
          : event.tool_name === 'Skill'
            ? { skill: args.skill }
            : args,
        actor?.id,
        event.tool_use_id,
        event.agent_id,
      );
      const updatedInput = ticketArgs
        ? {
            // Forward the original input so the SDK applies the schema only once.
            ...args,
            atelierTicket: toolGate.issue(
              id,
              event.tool_name,
              ticketArgs,
              actor?.id,
              event.session_id === sdkSessionId ? event.prompt_id : undefined,
            ),
          }
        : undefined;
      if (
        !native &&
        (event.tool_name === 'Write' || event.tool_name === 'Edit' || event.tool_name === 'Bash')
      ) {
        return decision('ask', '受控原生操作，由 canUseTool 按本轮审批策略裁决。');
      }
      return decision('allow', '受控工具，审批由工作台执行器按本轮设置处理。', updatedInput);
    } catch (error) {
      if (event.hook_event_name === 'PreToolUse') astPostEdit?.discardSnapshot(event.tool_use_id);
      if (event.hook_event_name === 'PreToolUse' && !signal.aborted) {
        const id = appToolId(event.tool_use_id, event.agent_id);
        if (ledger.hasSeenTool(id)) finishTool(id, false, cleanError(error));
        else if (!event.agent_id) ledger.recordBlockedTool(id, event.tool_name);
        store.event(run.id, sessionId, 'tool.blocked', {
          tool: event.tool_name,
          toolCallId: id,
          code: error instanceof AppError ? error.code : null,
          reason: cleanError(error),
        });
      }
      return decision('deny', cleanError(error));
    }
  };

  const postTool: HookCallback = async (event) => {
    if (event.hook_event_name !== 'PostToolUse') return {};
    if (event.tool_name === 'Agent') {
      if (event.session_id !== sdkSessionId || event.agent_id) return {};
      const id = appToolId(event.tool_use_id, event.agent_id);
      subagents.report(id, event.tool_response);
      turn.onToolBoundary();
      turn.sendInsertion();
      return {};
    }
    if (
      event.tool_name === 'TodoWrite' &&
      event.session_id === sdkSessionId &&
      !event.agent_id &&
      allowed('plan') &&
      !taskGraph &&
      !signal.aborted &&
      !turn.isClosing
    ) {
      const parsed = z.object({ todos: taskPlanSteps }).safeParse(event.tool_input);
      if (parsed.success) updatePlan(parsed.data.todos);
    }
    if (
      (event.tool_name === 'TaskCreate' || event.tool_name === 'TaskUpdate') &&
      taskGraph &&
      event.session_id === sdkSessionId &&
      allowed('plan') &&
      !signal.aborted &&
      !turn.isClosing
    ) {
      const nextPlan = taskGraph.applyToolResult(
        event.tool_name,
        event.tool_input,
        event.tool_response,
      );
      if (nextPlan) updatePlan(nextPlan, { syncGraph: false });
    }
    const id = appToolId(event.tool_use_id, event.agent_id);
    let replacement: ReturnType<typeof nativeOutputReplacement>;
    let logNote: string | undefined;
    let postOutcome: boolean | 'stopped' | 'unknown' = true;
    let postPreview = '';
    if (!mcpInputs.has(event.tool_name)) {
      const response = event.tool_response;
      const raw = JSON.stringify(response) ?? '';
      if (event.tool_name === 'Bash' && bash && event.session_id === sdkSessionId) {
        if (!event.agent_id) turn.onToolBoundary();
        const handoff = bash.handedOff(id, response);
        if (handoff) {
          if (handoff.terminal) await finishBashTask(handoff.terminal);
          turn.sendInsertion();
          return {};
        }
      }
      const outcome =
        event.tool_name === 'Bash' &&
        z.object({ interrupted: z.literal(true) }).safeParse(response).success
          ? 'stopped'
          : true;
      postOutcome = outcome;
      postPreview = raw;
      const hasSpill =
        event.tool_name === 'Bash' &&
        typeof response === 'object' &&
        response !== null &&
        'persistedOutputPath' in response;
      const saved = hasSpill
        ? await finishWithBashLog(id, event.tool_use_id, response, raw, event.session_id, outcome)
        : finishTool(id, outcome, raw);
      if (saved) {
        replacement = nativeOutputReplacement(event.tool_name, id, response, raw);
        if (saved.bashLog) logNote = bashLogNotice(id, saved.bashLog);
      }
      if (replacement || logNote) pagedOutputIds.add(id);
    }
    if (pluginAgentHooks && effectivePluginHookContext && !event.agent_id) {
      pluginAgentHooks.dispatchAfterToolCall(effectivePluginHookContext, {
        toolName: event.tool_name,
        ok: postOutcome,
        outputPreview:
          postPreview ||
          (typeof event.tool_response === 'string'
            ? event.tool_response
            : (JSON.stringify(event.tool_response) ?? '')),
        toolCallId: event.tool_use_id,
        agentId: event.agent_id,
      });
    }
    turn.sendInsertion();
    const scopedRules = projectRules?.matchToolInput(
      event.tool_name,
      event.tool_input,
      event.agent_id,
    );
    const astNote = await astPostEdit?.inspectAfterWrite(event);
    const context = [feedbackFor(id), replacement?.context, logNote, scopedRules, astNote]
      .filter(Boolean)
      .join('\n');
    if (!replacement && !context) return {};
    return {
      hookSpecificOutput: {
        hookEventName: 'PostToolUse' as const,
        ...(replacement ? { updatedToolOutput: replacement.value } : {}),
        ...(context ? { additionalContext: context } : {}),
      },
    };
  };

  const postToolFailure: HookCallback = async (event) => {
    if (event.hook_event_name === 'PostToolUseFailure') {
      astPostEdit?.discardSnapshot(event.tool_use_id);
      const id = appToolId(event.tool_use_id, event.agent_id);
      const error = cleanError(event.error, Infinity);
      if (event.tool_name === 'Bash' && bash?.deferFailureDuringStop(id, error)) return {};
      if (event.tool_name === 'Agent') {
        if (event.session_id !== sdkSessionId || event.agent_id) return {};
        subagents.finish(
          id,
          signal.aborted || event.is_interrupt === true ? 'stopped' : 'failed',
          error,
        );
        turn.sendInsertion();
        return {};
      }
      const failOutcome =
        event.tool_name === 'Bash' && event.is_interrupt === true ? 'stopped' : false;
      const saved = finishTool(
        id,
        failOutcome,
        error,
        event.tool_name === 'Bash' ? { status: 'receipt-only' } : undefined,
      );
      if (pluginAgentHooks && effectivePluginHookContext && !event.agent_id) {
        pluginAgentHooks.dispatchAfterToolCall(effectivePluginHookContext, {
          toolName: event.tool_name,
          ok: failOutcome,
          outputPreview: error,
          toolCallId: event.tool_use_id,
          agentId: event.agent_id,
        });
      }
      turn.sendInsertion();
      const pointer =
        saved && error.length > inlineOutputLimit
          ? [outputPointer(id, error.length), saved.bashLog && bashLogNotice(id, saved.bashLog)]
              .filter(Boolean)
              .join('\n')
          : undefined;
      if (pointer) pagedOutputIds.add(id);
      const context = [feedbackFor(id), pointer].filter(Boolean).join('\n');
      if (context)
        return {
          hookSpecificOutput: {
            hookEventName: 'PostToolUseFailure' as const,
            additionalContext: context,
          },
        };
    }
    return {};
  };

  const subagentStart: HookCallback = async (event) => {
    if (event.hook_event_name !== 'SubagentStart') return {};
    const context = projectRules?.subagentStartupContext();
    if (!context) return {};
    return {
      hookSpecificOutput: {
        hookEventName: 'SubagentStart' as const,
        additionalContext: context,
      },
    };
  };

  return {
    PreToolUse: [{ hooks: [preTool], onFailure: 'block' as const, timeout: 30 }],
    PostToolUse: [{ hooks: [postTool] }],
    PostToolUseFailure: [{ hooks: [postToolFailure] }],
    ...(projectRules ? { SubagentStart: [{ hooks: [subagentStart] }] } : {}),
  };
}
