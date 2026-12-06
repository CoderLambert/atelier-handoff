/**
 * @file 控制实时 Plan 的同一 SDK 查询及受控实施边界。
 * @implementation 批次放行前验证精确原生退出回执、工作区身份和 SDK MCP 就绪，再提交持久化阶段。
 * @updated 2026-11-30T03:30:00+08:00
 */
import type {
  CanUseTool,
  HookCallback,
  Query,
  SDKResultMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { lstatSync, realpathSync } from 'node:fs';
import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import type { Store } from '#server/store.js';
import {
  activateLivePlan,
  awaitLivePlanReview,
  endLivePlan,
  livePlanTitle,
} from './live-review.js';
import {
  buildPlanEditTools,
  buildRunMcpTools,
  planEditServerName,
  type RunMcpToolHost,
} from '../mcp-tools/index.js';
import { exitPlanTool, PlanProposalSdk } from './proposal-sdk.js';

interface CurrentQuery {
  store: Store;
  proposal: PlanProposalSdk;
  sdkSessionId: string;
  getConnection(): Query | undefined;
  cancellation: AbortController;
  capability: RunMcpToolHost['allowed'];
}

interface AcceptedExit {
  revision: string;
  toolUseId: string;
  plan: string;
  planFilePath: string;
}

const exitInput = z.object({ plan: z.string(), planFilePath: z.string() });

function workspaceIdentity(path: string) {
  const root = realpathSync(path);
  const metadata = lstatSync(path, { bigint: true });
  if (!metadata.isDirectory()) throw new Error('规划工作区不可用。');
  return `${root}\0${metadata.dev}:${metadata.ino}`;
}

function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export function assembleRunTools(host: RunMcpToolHost, live?: CurrentQuery) {
  const base = buildRunMcpTools(host);
  return { ...base, livePlan: live && createLiveSdkReview(host, live, base) };
}

function createLiveSdkReview(
  host: RunMcpToolHost,
  live: CurrentQuery,
  base: ReturnType<typeof buildRunMcpTools>,
) {
  const { run, workingDirectory: workspace, signal, verifyDispatch } = host;
  const { proposal, cancellation, store, sdkSessionId } = live;
  const sdkLifetime = new AbortController();
  const sdkCancellation = new AbortController();
  let reviewOpen = false;
  let stopWatchdog: ReturnType<typeof setTimeout> | undefined;
  const stopSdk = () => {
    // Closing the SDK transport first drops the permission reply and the CLI may
    // ask the model again. Give the held ExitPlanMode its interrupt reply first.
    if (reviewOpen) stopWatchdog = setTimeout(() => sdkCancellation.abort(), 1000);
    else sdkCancellation.abort();
  };
  signal.addEventListener('abort', stopSdk, { once: true });
  if (signal.aborted) stopSdk();
  let pending: AcceptedExit | undefined;
  let activating = false;
  let stoppedExit: string | undefined;
  let editing = false;
  let rootIdentity: string | undefined;
  let failure: string | null = null;
  const requireEditing = () => {
    host.verifyCurrent();
    const current = store.get('runs', run.id);
    if (!editing || current.livePlan?.phase !== 'editing' || current.mode !== 'edit')
      throw new Error('规划批准未完成，不可执行项目操作。');
  };
  const verifyWorkspace = () => {
    if (workspaceIdentity(workspace) !== rootIdentity) throw new Error('规划工作区已变化。');
  };
  const verifyEditing = () => {
    requireEditing();
    verifyWorkspace();
  };
  const verifyEditDispatch = async () => {
    await verifyDispatch();
    verifyEditing();
  };
  const tools = buildPlanEditTools({
    ...host,
    allowed: live.capability,
    verifyDispatch: verifyEditDispatch,
    verifyCurrent: verifyEditing,
  });
  const review = async (
    draft: Pick<AcceptedExit, 'plan' | 'planFilePath'>,
    toolUseId: string,
    callbackSignal: AbortSignal,
  ): ReturnType<CanUseTool> => {
    const title = livePlanTitle(draft.plan);
    if (!title) return { behavior: 'deny', message: '请使用包含非空一级标题的 Markdown 方案。' };
    const reviewSignal = AbortSignal.any([signal, callbackSignal, sdkLifetime.signal]);
    reviewOpen = true;
    try {
      const outcome = await awaitLivePlanReview(
        store,
        run,
        {
          sdkSessionId,
          toolUseId,
          text: draft.plan,
          title,
        },
        reviewSignal,
      );
      if (!reviewSignal.aborted && outcome.action === 'revise')
        return {
          behavior: 'deny',
          message: `请修订方案并在本轮重新提交。${outcome.feedback ? ` 用户反馈：${outcome.feedback}` : ''}`,
        };
      if (outcome.action !== 'approve' || reviewSignal.aborted) {
        stoppedExit = toolUseId;
        return { behavior: 'deny', message: '方案评审已结束，未批准实施。', interrupt: true };
      }
      await bounded(verifyDispatch(), reviewSignal);
      reviewSignal.throwIfAborted();
      verifyWorkspace();
      pending = { ...draft, toolUseId, revision: outcome.revision };
      // Build from the validated fields: ignore model-proposed allowedPrompts/permissions.
      return {
        behavior: 'allow',
        updatedInput: { plan: draft.plan, planFilePath: draft.planFilePath },
      };
    } catch {
      stoppedExit = toolUseId;
      if (!signal.aborted) failure = '规划运行已变化，未进入实施。';
      return { behavior: 'deny', message: '规划运行已变化，未批准实施。', interrupt: true };
    } finally {
      reviewOpen = false;
    }
  };
  const postBatch: HookCallback = async (event, _toolUseId, hook) => {
    if (event.hook_event_name !== 'PostToolBatch' || !pending || activating) return {};
    const approved = pending;
    activating = true;
    const boundary = AbortSignal.any([
      signal,
      hook.signal,
      sdkLifetime.signal,
      AbortSignal.timeout(3000),
    ]);
    try {
      const matches = event.tool_calls.filter((call) => call.tool_use_id === approved.toolUseId);
      const receipt = matches[0];
      const input = exitInput.safeParse(receipt?.tool_input);
      // This is the locked native tool's success result, not an SDK control request acknowledgement.
      if (
        event.session_id !== sdkSessionId ||
        event.agent_id ||
        event.permission_mode !== 'default' ||
        matches.length !== 1 ||
        receipt?.tool_name !== exitPlanTool ||
        !input.success ||
        input.data.plan !== approved.plan ||
        input.data.planFilePath !== approved.planFilePath ||
        typeof receipt.tool_response !== 'string' ||
        !receipt.tool_response.startsWith('User has approved your plan.') ||
        !receipt.tool_response.endsWith(`## Approved Plan:\n${approved.plan}`)
      )
        throw new Error('SDK 未确认这次退出规划。');
      const connection = live.getConnection();
      if (!connection || !rootIdentity) throw new Error('原规划运行已不可用。');
      if (tools.names.length) {
        const change = await bounded(
          connection.setMcpServers({ ...base.mcpServers, ...tools.servers }),
          boundary,
        );
        if (!change.added.includes(planEditServerName) || Object.keys(change.errors).length)
          throw new Error('SDK 无法注册受控实施工具。');
        for (;;) {
          const statuses = await bounded(connection.mcpServerStatus(), boundary);
          const server = statuses.find(({ name }) => name === planEditServerName);
          if (
            server?.status === 'connected' &&
            server.source === 'sdk' &&
            server.tools?.length === tools.names.length &&
            tools.names.every((name) => server.tools?.some((tool) => tool.name === name))
          )
            break;
          if (server && server.status !== 'pending' && server.status !== 'connected')
            throw new Error('SDK 实施工具不可用。');
          await delay(25, undefined, { signal: boundary });
        }
      }
      await bounded(verifyDispatch(), boundary);
      const draft = await bounded(proposal.readDraft(approved.planFilePath), boundary);
      if (draft !== approved.plan) throw new Error('规划草稿已变化。');
      boundary.throwIfAborted();
      host.verifyCurrent();
      verifyWorkspace();
      activateLivePlan(store, run, {
        revision: approved.revision,
        toolUseId: approved.toolUseId,
        sdkSessionId,
        workspace,
      });
      for (const [name, parse] of tools.mcpInputs) base.mcpInputs.set(name, parse);
      pending = undefined;
      editing = true;
      return {
        hookSpecificOutput: {
          hookEventName: 'PostToolBatch',
          additionalContext:
            '用户已批准当前方案。可使用 Write/Edit 或工作台受控工具继续当前任务；每项实际操作仍须单独审批。禁止再次调用 ExitPlanMode 或用其他工具绕开审批。',
        },
      };
    } catch {
      if (!signal.aborted) failure = '未能安全进入方案实施。请重新发起规划。';
      cancellation.abort();
      return {
        continue: false,
        stopReason: 'Plan activation failed; no implementation authority was granted.',
      };
    }
  };
  const intentionalStop = (result: SDKResultMessage) =>
    Boolean(
      stoppedExit &&
      result.session_id === sdkSessionId &&
      result.subtype === 'error_during_execution' &&
      (result.terminal_reason === 'aborted_tools' ||
        result.terminal_reason === 'aborted_streaming') &&
      result.permission_denials.some(
        ({ tool_name, tool_use_id }) => tool_name === exitPlanTool && tool_use_id === stoppedExit,
      ),
    );
  return {
    review,
    postBatch: [{ hooks: [postBatch], timeout: 5, onFailure: 'block' as const }],
    bindWorkspace() {
      rootIdentity = workspaceIdentity(workspace);
    },
    sdkCancellation,
    closeSdkHooks() {
      sdkLifetime.abort();
      signal.removeEventListener('abort', stopSdk);
      clearTimeout(stopWatchdog);
    },
    intentionalStop,
    get isEditing() {
      return editing;
    },
    verifyEditing,

    get failure() {
      return failure ?? (pending ? 'SDK 未完成已批准的规划批次。' : null);
    },
    end: () => endLivePlan(store, run),
  };
}
