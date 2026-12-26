/**
 * @file 将无工具的侧聊轮次接入常规运行、消息和转录。
 * @implementation 隔离 SDK 不留原生会话文件，每轮只恢复已核验的侧聊历史和冻结种子。
 * @updated 2026-12-26T01:24:00-06:00
 */
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { randomUUID } from 'node:crypto';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { AppError, now, type Run } from '#shared/types.js';
import {
  openAnthropicBridge,
  type AnthropicBridgeHandle,
} from '#server/modules/providers/index.js';
import { resolveModelTarget } from '#server/modules/providers/index.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { recentConversationContext } from '#server/infra/agent/session-checkpoint.js';
import type { Store } from '#server/store.js';
import { readRunUsage } from '../usage.js';
import type { AttachmentImages } from '../sdk/turn-coordinator.js';
import { resolveRunOutcome, type RunCancelReason } from '../run-outcome.js';
import { createStoredTranscriptLedger } from '../run-transcript-ledger.js';
import { withSideChatSeed } from './policy.js';
import { DiscussionCleanupError, isolatedDiscussion } from './discussion-sdk.js';

const inert = new Set(['text', 'thinking', 'redacted_thinking']);
const maxAnswerBytes = 32 * 1024;
const badReply = () => new AppError('SIDE_CHAT_INVALID_REPLY', '讨论未收到有效回复。', 502);
const unexpectedTool = () =>
  new AppError('SIDE_CHAT_UNEXPECTED_TOOL', '讨论输出包含工具操作，已停止。', 502);
const outputLimit = () => new AppError('SIDE_CHAT_OUTPUT_LIMIT', '讨论回复超出长度上限。', 502);

export async function executeSideDiscussion({
  store,
  run,
  input,
  live,
  validate,
  images,
  promptMessageId,
  timeout,
}: {
  store: Store;
  run: Run;
  input: string;
  live: { cancellation: AbortController; reason?: RunCancelReason };
  validate?: () => void;
  images?: AttachmentImages;
  promptMessageId?: SDKUserMessage['uuid'];
  timeout(): void;
}) {
  const { id, sessionId } = run;
  const cancel = live.cancellation;
  const verify = () => {
    cancel.signal.throwIfAborted();
    validate?.();
  };
  const ledger = createStoredTranscriptLedger(store, run);
  const assistantId = ledger.initialize(
    promptMessageId,
    () =>
      store.put('messages', {
        id: randomUUID(),
        runId: id,
        sessionId,
        role: 'assistant',
        text: '',
        createdAt: now(),
      }).id,
  );
  const forbidTool = (): never => {
    throw unexpectedTool();
  };
  let failure: string | null = null;
  let cleanupUncertain = false;
  let textBytes = 0;
  let gotResult = false;
  const target = resolveModelTarget(run.config);
  let bridge: AnthropicBridgeHandle | undefined;
  let observedModel = target.upstreamModelId;
  const started = performance.now();
  const scope = new ResourceScope();
  scope.setTimeout(timeout, run.config.timeoutMs);
  scope.setInterval(() => {
    try {
      verify();
    } catch (error) {
      if (!cancel.signal.aborted) cancel.abort(error);
    }
  }, 500);
  try {
    verify();
    const history = store.readTransaction(() => {
      const snapshot = store.sessionSnapshots.readRecovery(sessionId);
      const statuses = new Map(
        snapshot.runs
          .filter((prior) => prior.id !== id && prior.sideChat?.routeKey === run.sideChat?.routeKey)
          .map((prior) => [prior.id, prior.status]),
      );
      const visible = snapshot.messages
        .filter(
          ({ role, runId }) =>
            statuses.has(runId) && (role === 'user' || statuses.get(runId) === 'completed'),
        )
        .map((message) => ({ ...message, text: redactSecrets(message.text, 'checkpoint') }));
      return withSideChatSeed(
        store.sideChats.get(sessionId),
        recentConversationContext(run, visible, []),
      );
    });
    store.transaction(() => {
      store.update('sessions', sessionId, {
        sdkSessionId: null,
        sdkConfigKey: undefined,
        sdkCostTotal: undefined,
      });
      store.update('runs', id, { status: 'running', startedAt: now() });
      store.event(id, sessionId, 'run.status_changed', { status: 'running' });
    });
    ledger.startFlushing();
    if (target.protocol !== 'anthropic-messages') {
      bridge = await openAnthropicBridge(target, cancel.signal);
    }
    for await (const message of isolatedDiscussion({
      model: observedModel,
      url: bridge?.origin ?? run.config.gateway,
      token: bridge?.token ?? target.token,
      authScheme: bridge ? 'bearer' : target.authScheme,
      prompt: history ? `Quoted background:\n${history}\n\nCurrent request:\n${input}` : input,
      images,
      promptMessageId,
      cancel,
      verify,
    })) {
      verify();
      if (message.type === 'system' && message.subtype === 'init') {
        observedModel = message.model || observedModel;
        store.event(id, sessionId, 'sdk.initialized', {
          model: message.model,
          version: message.claude_code_version,
          tools: [],
          resumed: false,
        });
      } else if (message.type === 'stream_event') {
        if (message.parent_tool_use_id) throw unexpectedTool();
        const event = message.event;
        if (event.type === 'content_block_start' && !inert.has(event.content_block.type))
          throw unexpectedTool();
        if (
          event.type === 'content_block_delta' &&
          event.delta.type === 'text_delta' &&
          event.delta.text
        ) {
          if (!textBytes)
            store.event(id, sessionId, 'sdk.first_text', {
              elapsedMs: Math.round(performance.now() - started),
            });
          textBytes += Buffer.byteLength(event.delta.text);
          if (textBytes > maxAnswerBytes) throw outputLimit();
        }
        ledger.acceptStream(message, assistantId, forbidTool);
      } else if (message.type === 'assistant') {
        if (
          message.parent_tool_use_id ||
          message.message.content.some((block) => !inert.has(block.type))
        )
          throw unexpectedTool();
        if (message.error) throw badReply();
        const bytes = message.message.content.reduce(
          (count, block) => count + (block.type === 'text' ? Buffer.byteLength(block.text) : 0),
          0,
        );
        if (bytes > maxAnswerBytes) throw outputLimit();
        ledger.acceptAssistant(message, assistantId, forbidTool);
      } else if (message.type === 'result') {
        if (message.permission_denials.length) throw unexpectedTool();
        const { usage } = readRunUsage(message, observedModel, 0);
        store.update('runs', id, { usage });
        store.event(id, sessionId, 'usage.updated', {});
        if (message.subtype !== 'success' || message.is_error || !message.result.trim())
          throw badReply();
        if (
          message.stop_reason === 'max_tokens' ||
          Buffer.byteLength(message.result) > maxAnswerBytes
        )
          throw outputLimit();
        ledger.fallback(assistantId, message.result);
        gotResult = true;
        break;
      }
    }
    verify();
    if (!gotResult) throw badReply();
  } catch (error) {
    const cause =
      cancel.signal.aborted && cancel.signal.reason instanceof AppError
        ? cancel.signal.reason
        : error;
    cleanupUncertain = error instanceof DiscussionCleanupError;
    failure =
      cause instanceof AppError || cause instanceof DiscussionCleanupError
        ? cause.message
        : badReply().message;
    if (!live.reason)
      store.event(id, sessionId, 'sdk.error', {
        stage: 'discussion',
        code: cause instanceof AppError ? cause.code : null,
      });
  } finally {
    scope.dispose();
    try {
      await bridge?.close();
    } catch (closeError) {
      console.warn('[side-chat] failed to close discussion bridge:', closeError);
    }
    ledger.dispose();
    const { status, reason, error } = resolveRunOutcome({
      cleanupUncertain,
      cancelReason: live.reason,
      hasFinalResult: true,
      failure,
    });
    store.transaction(() => {
      store.update('runs', id, {
        status,
        reason,
        error,
        endedAt: now(),
        transcript: ledger.finalize(),
      });
      store.update('sessions', sessionId, { updatedAt: now() });
      store.event(id, sessionId, 'run.finished', { status, reason });
    });
  }
}
