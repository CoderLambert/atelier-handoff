/**
 * @file 清理智能体运行资源并持久化运行终态、锚点与未完成工具。
 * @implementation 从原 server/infra/agent/agent.ts 的 finally 块拆分，保证运行收尾与插件回调幂等有序执行。
 * @updated 2026-12-27T02:01:00-06:00
 */
import type { SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { now, type Run } from '#shared/types.js';
import type { NativeBashTasks } from '#server/infra/agent/native-bash.js';
import type { RequestTiming } from '#server/infra/agent/request-timing.js';
import type { SubagentRun } from '#server/infra/agent/subagent-run.js';
import type { createPluginRunHooks } from '#server/modules/plugins/index.js';
import type { RunAcceptanceStop } from '../acceptance/stop.js';
import type { PlanProposalSdk } from '../plan/proposal-sdk.js';
import { finalizeUnfinishedRunTools } from '../recovery.js';
import type { RunEnvironment } from '../run-environment.js';
import { resolveRunOutcome } from '../run-outcome.js';
import type { createRunProcessOwner } from '../run-process-owner.js';
import type { createStoredTranscriptLedger } from '../run-transcript-ledger.js';
import type { AgentRuntimeConnection } from '../sdk/runtime-adapter.js';
import type { LiveTurnCoordinator } from '../sdk/turn-coordinator.js';
import type { ToolInvocationGate } from '../tools/invocation-gate.js';
import { saveCompletedRunAnchors, type CompletedTurnAnchor } from './compact-resume.js';
import type { AgentRunContext, LiveRun } from './types.js';

export interface FinalizeAgentRunInput {
  ctx: AgentRunContext;
  run: Run;
  sessionId: string;
  configKey: string;
  trackProcessTree: boolean;
  live: LiveRun;
  failure: string | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  connection: AgentRuntimeConnection | undefined;
  proposal: PlanProposalSdk | undefined;
  livePlan:
    | {
        closeSdkHooks: () => void;
        failure?: string | null;
        end: () => void;
      }
    | undefined;
  turn: LiveTurnCoordinator;
  acceptance: RunAcceptanceStop;
  toolWork: Map<Promise<unknown>, string | undefined>;
  subagents: SubagentRun;
  bash: NativeBashTasks | undefined;
  ledger: ReturnType<typeof createStoredTranscriptLedger>;
  processOwner: ReturnType<typeof createRunProcessOwner>;
  environment: RunEnvironment;
  requestTiming: RequestTiming;
  toolGate: ToolInvocationGate;
  completedTurns: CompletedTurnAnchor[];
  finishTool: (id: string, status: boolean | 'stopped' | 'unknown', text: string) => void;
  pluginHooks: ReturnType<typeof createPluginRunHooks>;
}

export async function finalizeAgentRun(input: FinalizeAgentRunInput): Promise<void> {
  const {
    ctx,
    run,
    sessionId,
    configKey,
    trackProcessTree,
    live,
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
  } = input;
  let { failure } = input;
  const streamEnded = performance.now();
  livePlan?.closeSdkHooks();
  live.stopSubagent = undefined;
  live.controlBash = undefined;
  live.canInsertNext = undefined;
  live.canInsertNow = undefined;
  // Block new approvals and queued writes whenever the SDK can no longer consume their results.
  turn.onClosing();
  acceptance.close();
  const finalResult: SDKResultMessage | undefined = turn.result;
  if (!finalResult || toolWork.size || subagents.active || bash?.hasDeferredReceipt)
    live.cancellation.abort();
  // Release the queue claim before canceling approvals and flushing the last transcript changes.
  turn.releaseUnconfirmedInput();
  clearTimeout(timer);
  ctx.permissions.cancelRun(run.id);
  ledger.dispose();
  turn.dispose();
  connection?.close();
  const { cleanupUncertain, failure: processFailure } = await processOwner
    .cleanup()
    .catch((err) => ({ cleanupUncertain: true, failure: ctx.cleanError(err) }));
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
    ctx.store.update('sessions', sessionId, {
      sdkCostTotal: undefined,
      sdkConfigKey: undefined,
    });
  const { status, reason, error } = resolveRunOutcome({
    cleanupUncertain,
    cancelReason: live.reason,
    hasFinalResult: Boolean(finalResult),
    failure,
  });
  if (!proposal && status === 'completed' && finalResult?.subtype === 'success')
    saveCompletedRunAnchors({
      store: ctx.store,
      run,
      sdkSessionId: finalResult.session_id,
      configKey,
      turns: completedTurns,
    });
  ctx.store.transaction(() => {
    ctx.store.update('runs', run.id, {
      ...ledger.finalizeRun(finalResult),
      ...(proposal &&
        (status !== 'completed' || !proposal.handoffAcknowledged) && { proposal: undefined }),
      ...(timing.records.length > 0 && { requestTiming: timing }),
      status,
      endedAt: now(),
      reason,
      error,
    });
    finalizeUnfinishedRunTools(ctx.store, run.id, {
      onBashTool: (item) => finishTool(item.id, 'unknown', ''),
    });
    ctx.store.update('sessions', sessionId, { updatedAt: now() });
    ctx.store.event(run.id, sessionId, 'run.finished', {
      status,
      reason,
      fromChannel: Boolean(run.channelRouteRevision),
      promptPreview: run.prompt.split('\n')[0]?.trim().slice(0, 80) ?? '',
    });
  });
  pluginHooks?.onRunCompleted({ status, reason, error });
}
