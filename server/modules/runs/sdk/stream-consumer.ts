/**
 * @file 消费 Claude SDK 运行消息流并推进回合、任务与用量状态。
 * @implementation 处理初始化、压缩边界、任务通知、增量流、助手回复、工具结果与终态汇总，在中断前按唯一消息累计部分用量，将状态变化同步到存储和事件流。
 * @updated 2026-12-29T00:42:00-08:00
 */
import type { query, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { draftTools, exitPlanTool } from '../plan/proposal-sdk.js';
import type { BashControl } from '#shared/run/bash-execution.js';
import { AppError, type ModelPricing, type Run, type ToolCall } from '#shared/types.js';
import { sampleContextUsage } from '../context-usage.js';
import type { BashTaskReceipt, NativeBashTasks } from '#server/infra/agent/native-bash.js';
import type { RequestTiming } from '#server/infra/agent/request-timing.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import type { Store } from '#server/store.js';
import type { SubagentRun } from '#server/infra/agent/subagent-run.js';
import { calculateModelCostUsd, readRunUsage } from '../usage.js';
import { sdkInputIds, type LiveTurnCoordinator } from './turn-coordinator.js';
import type { RunTranscriptLedger } from '../run-transcript-ledger.js';
import type { SdkTaskCoordinator } from './task-coordinator.js';
import { sanitizeSdkNotice, SdkNoticeGuard } from './notice-guard.js';

import type { RunCancelReason } from '../run-outcome.js';

export interface LiveRunControls {
  cancellation: AbortController;
  reason?: RunCancelReason;
  stopSubagent?: (id: string) => Promise<void>;
  controlBash?: (toolId: string, action: BashControl['action']) => Promise<void>;
  canInsertNow?: () => boolean;
  canInsertNext?: () => boolean;
}

export interface SdkStreamConsumerDeps {
  connection: ReturnType<typeof query>;
  run: Run;
  sessionId: string;
  configKey: string;
  resumeExisting: boolean;
  planHandoff?: (result: SDKResultMessage) => boolean;
  initialModel: string;
  initialCost: number | null;
  signal: AbortSignal;
  live: LiveRunControls;
  store: Store;
  turn: LiveTurnCoordinator;
  ledger: RunTranscriptLedger;
  tasks: SdkTaskCoordinator;
  subagents: SubagentRun;
  bash?: NativeBashTasks;
  requestTiming: RequestTiming;
  candidates: Map<string, RunSkill>;
  capturing: Set<string>;
  appToolId: (id: string, agentId?: string) => string;
  finishTool: (
    id: string,
    ok: boolean | 'stopped' | 'unknown',
    output: string,
    bashLog?: ToolCall['bashLog'],
  ) => ToolCall | undefined;
  finishBashTask: (task: BashTaskReceipt) => Promise<void>;
  getAssistantId: () => string;
  setAssistantAnchor: (anchor: string | undefined, ownerId?: string) => void;
  cleanError: (error: unknown, maxChars?: number) => string;
  noticeGuard?: SdkNoticeGuard;
  resolveModelPricing?: (modelId: string, config?: Run['config']) => ModelPricing | undefined;
}

export async function consumeSdkStream(
  deps: SdkStreamConsumerDeps,
): Promise<{ failure: string | null }> {
  const {
    connection,
    run,
    sessionId,
    configKey,
    resumeExisting,
    planHandoff,
    signal,
    live,
    store,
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
    finishBashTask,
    getAssistantId,
    setAssistantAnchor,
    cleanError,
    resolveModelPricing,
  } = deps;
  const noticeGuard = deps.noticeGuard ?? new SdkNoticeGuard();

  let observedModel = deps.initialModel;
  let previousCost = deps.initialCost;
  let firstText = true;
  let lastHeartbeat = 0;
  let failure: string | null = null;
  let handedOff = false;
  let receivedResult = false;
  let compactedMeta:
    | { trigger?: string; pre_tokens?: number; post_tokens?: number; duration_ms?: number }
    | undefined;
  const assistantUsages = new Map<
    string,
    { input: number; output: number; cacheRead: number; cacheCreation: number }
  >();
  let mainStreamMessageId: string | undefined;
  const recordMessageUsage = (
    id: string | undefined,
    raw:
      | {
          input_tokens?: unknown;
          output_tokens?: unknown;
          cache_read_input_tokens?: unknown;
          cache_creation_input_tokens?: unknown;
        }
      | undefined,
  ) => {
    if (!id || !raw) return;
    const prev = assistantUsages.get(id);
    const count = (value: unknown) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
    assistantUsages.set(id, {
      input: Math.max(prev?.input ?? 0, count(raw.input_tokens)),
      output: Math.max(prev?.output ?? 0, count(raw.output_tokens)),
      cacheRead: Math.max(prev?.cacheRead ?? 0, count(raw.cache_read_input_tokens)),
      cacheCreation: Math.max(prev?.cacheCreation ?? 0, count(raw.cache_creation_input_tokens)),
    });
  };
  const isPrivatePlanTool = (tool: string) =>
    Boolean(planHandoff && (tool === exitPlanTool || draftTools.includes(tool)));
  let contextSessionId: string | undefined;

  try {
    for await (const message of connection) {
      const assistantId = getAssistantId();
      if (message.type === 'system' && message.subtype === 'init') {
        contextSessionId = message.session_id;
        live.stopSubagent = async (id) => {
          if (!live.stopSubagent)
            throw new AppError('SUBAGENT_NOT_ACTIVE', '子任务已结束或尚未就绪。', 409);
          await subagents.stop(connection, id);
        };
        if (bash && !turn.isDrainingInput) {
          live.controlBash = async (id, action) => {
            try {
              await bash.control(connection, id, action);
            } catch (error) {
              const rejected = action === 'stop' ? bash.failureAfterRejectedStop(id) : undefined;
              if (rejected !== undefined) {
                finishTool(id, false, rejected, { status: 'receipt-only' });
                turn.sendInsertion();
                turn.afterDeferredWork();
              }
              throw error;
            }
          };
          live.canInsertNow = () => turn.canInsertNow();
          live.canInsertNext = () => turn.canInsertNext();
        }
        const firstInit = turn.onInitialized(connection);
        observedModel = message.model || observedModel;
        if (!planHandoff)
          store.update('sessions', sessionId, {
            sdkSessionId: message.session_id,
            sdkMode: run.mode,
            sdkConfigKey: configKey,
            ...(firstInit && !resumeExisting ? { sdkCostTotal: 0 } : {}),
          });
        if (candidates.size) {
          const discovered = new Set(message.skills ?? []);
          const items: Pick<RunSkill, 'id' | 'name' | 'version' | 'source'>[] = [];
          const missing: typeof items = [];
          for (const [key, { id, name, version, source }] of candidates) {
            (discovered.has(key) ? items : missing).push({ id, name, version, source });
          }
          store.event(run.id, sessionId, 'skills.discovered', {
            items,
            missing,
            count: items.length,
            missingCount: missing.length,
          });
        }
        store.event(run.id, sessionId, 'sdk.initialized', {
          model: message.model,
          version: message.claude_code_version,
          tools: message.tools,
          resumed: !!resumeExisting,
        });
      } else if (message.type === 'system' && message.subtype === 'session_state_changed') {
        turn.onSessionStateChanged(message.session_id, message.state);
      } else if (message.type === 'system' && message.subtype === 'task_started') {
        tasks.handleStarted(message);
      } else if (message.type === 'system' && message.subtype === 'task_updated') {
        tasks.handleUpdated(message);
        turn.sendInsertion();
      } else if (message.type === 'system' && message.subtype === 'task_notification') {
        const { subagentFinished, bashReceipt } = tasks.handleNotification(message);
        if (subagentFinished) {
          turn.sendInsertion();
          turn.afterDeferredWork();
        }
        if (bashReceipt && !capturing.has(bashReceipt.id)) {
          await finishBashTask(bashReceipt);
          turn.afterDeferredWork();
        }
      } else if (message.type === 'stream_event') {
        requestTiming.observe(message, Date.now(), performance.now());
        if (message.parent_tool_use_id) continue;
        const event = message.event;
        turn.acknowledgeInsertion(message.session_id, sdkInputIds(message), 'reply');
        if (
          event.type === 'content_block_start' &&
          event.content_block.type === 'tool_use' &&
          isPrivatePlanTool(event.content_block.name)
        )
          continue;
        ledger.acceptStream(message, assistantId, appToolId);
        if (event.type === 'message_start') {
          mainStreamMessageId = event.message.id;
          recordMessageUsage(mainStreamMessageId, event.message.usage);
          turn.onModelStarted();
        } else if (event.type === 'message_delta') {
          recordMessageUsage(mainStreamMessageId, event.usage);
        } else if (event.type === 'message_stop') {
          mainStreamMessageId = undefined;
        }
        if (
          firstText &&
          event.type === 'content_block_delta' &&
          event.delta.type === 'text_delta' &&
          event.delta.text
        ) {
          firstText = false;
          store.event(run.id, sessionId, 'sdk.first_text', {
            elapsedMs:
              Date.now() - Date.parse(store.get('runs', run.id).startedAt ?? run.createdAt),
          });
        }
      } else if (
        message.type === 'tool_progress' ||
        (message.type === 'system' && message.subtype === 'task_progress')
      ) {
        // Persist an actual SDK heartbeat at most once per fifteen seconds for this run.
        if (Date.now() - lastHeartbeat >= 15_000) {
          lastHeartbeat = Date.now();
          if (message.type === 'tool_progress' && message.tool_name === 'Bash')
            bash?.progress(message.tool_use_id, message.session_id, message.task_id);
          store.event(
            run.id,
            sessionId,
            'harness.progress',
            message.type === 'tool_progress'
              ? {
                  kind: 'running',
                  summary: `${message.tool_name} 正在执行（${Math.round(message.elapsed_time_seconds)} 秒）`,
                  toolUseId: message.tool_use_id,
                }
              : {
                  kind: 'running',
                  summary: `子任务正在执行，已调用 ${message.usage.tool_uses} 次工具。`,
                  taskId: message.task_id,
                },
          );
        }
      } else if (message.type === 'system' && message.subtype === 'permission_denied') {
        const id = appToolId(message.tool_use_id, message.agent_id);
        if (!message.agent_id) ledger.recordBlockedTool(id, message.tool_name);
        store.event(run.id, sessionId, 'sdk.notice', {
          type: message.type,
          subtype: message.subtype,
        });
      } else if (message.type === 'system' && message.subtype === 'compact_boundary') {
        const meta = message.compact_metadata;
        compactedMeta = meta;
        store.event(run.id, sessionId, 'sdk.compacted', {
          trigger: meta.trigger,
          preTokens: meta.pre_tokens,
          postTokens: 'post_tokens' in meta ? (meta.post_tokens ?? null) : null,
          durationMs: 'duration_ms' in meta ? (meta.duration_ms ?? null) : null,
        });
      } else if (message.type === 'system' && message.subtype === 'api_retry') {
        store.event(run.id, sessionId, 'sdk.api_retry', {
          ...(live.reason && { afterStopRequested: true }),
          attempt: message.attempt,
          maxRetries: message.max_retries,
          retryDelayMs: message.retry_delay_ms,
          httpStatus: message.error_status,
          error: message.error,
          noResponse: message.no_response,
        });
      } else if (message.type === 'assistant') {
        requestTiming.linkAssistant(message.request_id, message.message.id);
        if (!message.parent_tool_use_id && !message.agent_id)
          recordMessageUsage(message.message.id, message.message.usage);
        if (message.parent_tool_use_id || message.agent_id) continue;
        if (!message.error)
          turn.acknowledgeInsertion(message.session_id, sdkInputIds(message), 'reply');
        const visible = planHandoff
          ? {
              ...message,
              message: {
                ...message.message,
                content: message.message.content.filter(
                  (block) => block.type !== 'tool_use' || !isPrivatePlanTool(block.name),
                ),
              },
            }
          : message;
        const owner = ledger.acceptAssistant(visible, assistantId, appToolId);
        setAssistantAnchor(
          !message.error && !message.message.content.some((block) => block.type === 'tool_use')
            ? message.uuid
            : undefined,
          owner,
        );
        const { error } = message;
        if (error) {
          ledger.recordNotice(message.uuid, (position) => ({
            ...position,
            kind: 'api_error',
            code: error,
          }));
          store.event(run.id, sessionId, 'sdk.error', {
            stage: 'assistant',
            code: error,
          });
        }
      } else if (message.type === 'user' && 'isReplay' in message && message.isReplay) {
        if (
          message.parent_tool_use_id === null &&
          !('agent_id' in message && message.agent_id) &&
          !message.isSynthetic
        )
          turn.acknowledgeInsertion(message.session_id, [message.uuid], 'replay');
      } else if (message.type === 'user' && Array.isArray(message.message.content)) {
        for (const block of message.message.content)
          if (block.type === 'tool_result') {
            const actor = 'agent_id' in message ? message.agent_id : undefined;
            const id = appToolId(block.tool_use_id, actor);
            let record: ToolCall;
            try {
              record = store.get('tools', id);
            } catch {
              // The SDK can reject an unavailable tool before invoking the hook.
              const name = !actor && block.is_error ? ledger.toolPosition(id)?.name : undefined;
              if (name) {
                ledger.recordBlockedTool(id, name);
                store.event(run.id, sessionId, 'tool.blocked', {
                  toolCallId: id,
                  tool: name,
                  code: null,
                });
              }
              continue;
            }
            if (
              record.status === 'running' &&
              record.name !== 'Agent' &&
              !capturing.has(id) &&
              !bash?.awaitingTerminal(id)
            )
              finishTool(
                id,
                !block.is_error,
                typeof block.content === 'string' ? block.content : JSON.stringify(block.content),
              );
          }
      } else if (message.type === 'result') {
        receivedResult = true;
        handedOff = planHandoff?.(message) === true;
        const continuingInsertion = turn.onFinalResult(message);
        for (const denied of message.permission_denials) {
          const id = appToolId(denied.tool_use_id);
          if (ledger.toolPosition(id)?.name) ledger.recordBlockedTool(id, denied.tool_name);
        }
        if (!continuingInsertion && message.subtype === 'success') {
          if (run.purpose === 'compact' && !message.result.trim()) {
            const pre = compactedMeta?.pre_tokens;
            const post = compactedMeta?.post_tokens;
            const summary =
              typeof pre === 'number' && typeof post === 'number'
                ? `上下文已压缩（${pre.toLocaleString('en-US')} → ${post.toLocaleString('en-US')} tokens）。`
                : typeof pre === 'number'
                  ? `上下文已压缩（压缩前 ${pre.toLocaleString('en-US')} tokens）。`
                  : '上下文已压缩。';
            ledger.fallback(assistantId, summary);
          } else {
            ledger.fallback(assistantId, message.result);
          }
        }
        const pricing =
          resolveModelPricing?.(observedModel, run.config) ??
          (observedModel !== run.config.model
            ? resolveModelPricing?.(run.config.model, run.config)
            : undefined);
        const { usage, cumulativeCost } = readRunUsage(
          message,
          observedModel,
          previousCost,
          pricing,
        );
        previousCost = cumulativeCost ?? previousCost;
        if (!planHandoff)
          store.update('sessions', sessionId, { sdkCostTotal: cumulativeCost ?? undefined });
        const contextUsage =
          !planHandoff &&
          !continuingInsertion &&
          !bash?.hasDeferredReceipt &&
          !subagents.active &&
          !message.is_error &&
          contextSessionId
            ? await sampleContextUsage(connection, contextSessionId, signal)
            : undefined;
        store.update('runs', run.id, { usage, ...(contextUsage && { contextUsage }) });
        store.event(run.id, sessionId, 'sdk.result', {
          subtype: message.subtype,
          isError: message.is_error,
          ...(handedOff && { disposition: 'proposal_review' }),
          terminalReason: message.terminal_reason ?? null,
          stopReason: message.stop_reason,
          httpStatus: 'api_error_status' in message ? (message.api_error_status ?? null) : null,
          turns: message.num_turns,
          durationMs: message.duration_ms,
          apiDurationMs: message.duration_api_ms,
          ttftMs: 'ttft_ms' in message ? (message.ttft_ms ?? null) : null,
          deniedTools: message.permission_denials?.length ?? null,
        });
        store.event(run.id, sessionId, 'usage.updated', {});
        const action = turn.afterResultRecorded(() => ledger.flush());
        if (action === 'unfinished-subagents') {
          failure = '主会话结束时仍有未收尾的子任务。';
          live.cancellation.abort();
        }
        if (action !== 'continue') break;
      } else {
        const subtype =
          'subtype' in message && typeof message.subtype === 'string' ? message.subtype : null;
        if (noticeGuard.allow(message.type, subtype)) {
          store.event(run.id, sessionId, 'sdk.notice', sanitizeSdkNotice(message.type, subtype));
        }
      }
    }
  } finally {
    if (!receivedResult && assistantUsages.size > 0) {
      let inputTokens = 0;
      let outputTokens = 0;
      let cacheReadTokens = 0;
      let cacheCreationTokens = 0;
      for (const item of assistantUsages.values()) {
        inputTokens += item.input;
        outputTokens += item.output;
        cacheReadTokens += item.cacheRead;
        cacheCreationTokens += item.cacheCreation;
      }
      const partialPricing =
        resolveModelPricing?.(observedModel, run.config) ??
        (observedModel !== run.config.model
          ? resolveModelPricing?.(run.config.model, run.config)
          : undefined);
      const partialCostEstimateUsd = calculateModelCostUsd(
        { inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens },
        partialPricing,
      );
      store.update('runs', run.id, {
        usage: {
          model: observedModel,
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheCreationTokens,
          sdkEstimateUsd: null,
          costEstimateUsd: partialCostEstimateUsd,
          pricingBasis: partialCostEstimateUsd !== null ? 'models-dev' : 'unknown',
          complete: false,
        },
      });
      store.event(run.id, sessionId, 'sdk.partial_summary', {
        turns: assistantUsages.size,
      });
      store.event(run.id, sessionId, 'usage.updated', {});
    }
    const noticeSummary = noticeGuard.summarize();
    if (noticeSummary) store.event(run.id, sessionId, 'sdk.notice', noticeSummary);
  }

  const inputFailure = turn.unsettledInputFailure();
  const finalResult = turn.result;
  if (inputFailure) failure = inputFailure;
  else if (bash?.hasDeferredReceipt && !signal.aborted)
    failure = 'SDK 连接结束，Bash 命令未返回终态。';
  else if (subagents.active && !signal.aborted) failure = '主会话结束时仍有未收尾的子任务。';
  else if (!finalResult && !signal.aborted) failure = 'SDK 连接已结束，但未返回终态。';
  else if (!handedOff && finalResult?.is_error)
    failure =
      finalResult.subtype === 'success'
        ? cleanError(finalResult.result)
        : cleanError(finalResult.errors.join('\n'));

  return { failure };
}
