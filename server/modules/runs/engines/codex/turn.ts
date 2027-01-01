/**
 * @file 管理 Codex 当前轮次的事件顺序、交互与取消回执。
 * @implementation 按线程和原生轮次筛选通知，关联受控 MCP 项目，溢出、断线与终态撤销本轮授权。向路由传递已核对的原生审批类型。
 * @updated 2027-01-01T19:35:00+08:00
 */
import { z } from 'zod';
import {
  engineEventSchema,
  engineInputSchema,
  type EngineEvent,
  type EngineTurn,
} from '#shared/sessions/interop/index.js';
import type { CodexMessage } from '#server/infra/agent/codex/transport.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import type { CodexTurnAuthority } from './authority.js';
import { createApprovals, rejectRequest } from './approvals.js';
import { nativeId, turn, type Input, type Transport } from './types.js';

// Keep only a stable category. Error bodies may contain credentials or URLs.
function failureCode(raw: unknown) {
  const error = z
    .object({ message: z.string().optional(), codexErrorInfo: z.unknown().optional() })
    .safeParse(raw);
  if (!error.success) return;
  const detail = (error.data.message ?? '') + ' ' + JSON.stringify(error.data.codexErrorInfo ?? '');
  if (/\b401\b|unauthorized|authenticationFailed|invalid_token/iu.test(detail))
    return 'codex_auth_required';
  if (/\b429\b|usageLimitExceeded|rate.limit/iu.test(detail)) return 'codex_rate_limit';
  if (/connectionFailed|network error|timed out|streamDisconnected/iu.test(detail))
    return 'codex_network_error';
  return 'codex_request_failed';
}
const context = z.object({ threadId: z.string(), turnId: z.string().nullish() });
const op = z.object({
  item: z.object({
    type: nativeId,
    id: nativeId,
    status: z.string().optional(),
    changes: z
      .array(
        z.object({
          path: z.string(),
          kind: z.object({ move_path: z.string().nullish() }).optional(),
        }),
      )
      .optional(),
    error: z.object({ message: z.string() }).nullish(),
  }),
});
const usage = z.object({
  tokenUsage: z.object({
    last: z.object({ inputTokens: z.int().nonnegative(), outputTokens: z.int().nonnegative() }),
  }),
});
const delta = z.object({ itemId: nativeId, delta: z.string() });
const completed = z.object({ turn });

export function createTurn(
  transport: Transport,
  threadId: string,
  route: EngineTurn,
  timeoutMs: number,
  authority?: CodexTurnAuthority,
) {
  const scope = new ResourceScope();
  const warnings: string[] = [];
  const queue: EngineEvent[] = [];
  let seq = 0;
  let bytes = 0;
  let wake: (() => void) | undefined;
  let done = false;
  let failure: string | undefined;
  let canceling = false;
  let started = false;
  // 0.180.0 may acknowledge turn/start before the turn is active for steer/interrupt.
  scope.setTimeout(() => {
    if (!started) void transport.close('turn_start_timeout');
  }, timeoutMs);
  function confirmStart() {
    if (started) return;
    started = true;
    emit({ type: 'started' });
    for (const message of warnings) emit({ type: 'warning', message });
    warnings.length = 0;
    if (canceling) sendInterrupt();
  }
  const files = new Map<string, string>();
  const approvals = createApprovals(transport, route, emit, files, authority);
  function emit(payload: EngineEvent['payload']) {
    if (done) return;
    if (payload.type === 'finished') {
      done = true;
      approvals.clear();
      authority?.close();
      scope.dispose();
    } else {
      bytes += Buffer.byteLength(JSON.stringify(payload));
      if (queue.length >= 256 || bytes > 2 * 1024 * 1024) {
        void transport.close('queue_overflow');
        return;
      }
    }
    const last = queue.at(-1)?.payload;
    if (
      payload.type === 'message.delta' &&
      last?.type === 'message.delta' &&
      last.itemId === payload.itemId &&
      last.text.length < 16384
    ) {
      last.text += payload.text;
      bytes -= Buffer.byteLength(JSON.stringify({ ...payload, text: '' }));
      return;
    }
    queue.push(engineEventSchema.parse({ ...route, seq: ++seq, payload }));
    wake?.();
  }
  function receive(message: CodexMessage) {
    const { method, params, id } = message;
    const owner = context.safeParse(params);
    if (done || !owner.success || owner.data.threadId !== threadId)
      return rejectRequest(transport, message);
    if (id !== undefined) {
      if (canceling || owner.data.turnId !== route.turnId) return rejectRequest(transport, message);
      confirmStart();
      return approvals.request(message);
    }
    if (method === 'warning' && (!owner.data.turnId || owner.data.turnId === route.turnId)) {
      const raw = z.object({ message: z.string().min(1) }).parse(params);
      const message = redactSecrets(raw.message, 'checkpoint').slice(0, 2048) || 'codex_warning';
      if (started) emit({ type: 'warning', message });
      else if (warnings.length < 32) warnings.push(message);
      else void transport.close('queue_overflow');
      return;
    }
    if (method === 'serverRequest/resolved') {
      approvals.resolved(
        z.object({ requestId: z.union([z.int(), z.string()]) }).parse(params).requestId,
      );
      return;
    }
    if (method === 'turn/started' || method === 'turn/completed') {
      const { turn } = completed.parse(params);
      if (turn.id !== route.turnId) return;
      confirmStart();
      if (method === 'turn/started') return;
      if (turn.status === 'inProgress') throw new Error('invalid_terminal');
      if (turn.status === 'interrupted')
        emit({
          type: 'finished',
          status: canceling ? 'stopped' : 'interrupted',
          reason: 'interrupted',
        });
      else if (turn.status === 'failed')
        emit({
          type: 'finished',
          status: 'failed',
          reason: failureCode(turn.error) ?? failure ?? 'codex_request_failed',
        });
      else emit({ type: 'finished', status: turn.status });
      return;
    }
    if (owner.data.turnId !== route.turnId) return rejectRequest(transport, message);
    confirmStart();
    if (method === 'item/agentMessage/delta') {
      const value = delta.parse(params);
      emit({ type: 'message.delta', itemId: value.itemId, text: value.delta });
    } else if (method === 'thread/tokenUsage/updated') {
      emit({ type: 'usage', ...usage.parse(params).tokenUsage.last, costUsd: null });
    } else if (method === 'item/started' || method === 'item/completed') {
      const { item } = op.parse(params);
      if (authority && !canceling && item.type === 'mcpToolCall') {
        if (method === 'item/started')
          authority.started(z.object({ item: z.unknown() }).parse(params).item);
        else authority.finished(item.id);
      }
      if (item.type === 'fileChange') {
        if (method === 'item/started' && item.changes?.length) {
          const paths = item.changes
            .map((entry) => [entry.path, entry.kind?.move_path].filter(Boolean).join(' → '))
            .join('\n');
          if (files.size < 128 && paths.length <= 4096) files.set(item.id, paths);
        } else files.delete(item.id);
      }
      if (['userMessage', 'agentMessage', 'reasoning', 'plan'].includes(item.type)) return;
      if (method === 'item/started')
        emit({ type: 'operation.started', itemId: item.id, name: item.type });
      else
        emit({
          type: 'operation.finished',
          itemId: item.id,
          status:
            item.status === 'declined' ||
            (item.type === 'mcpToolCall' && item.error?.message === 'user rejected MCP tool call')
              ? 'denied'
              : item.status === 'cancelled' || item.status === 'canceled'
                ? 'canceled'
                : item.status === 'completed' || item.status === undefined
                  ? 'succeeded'
                  : 'failed',
        });
    } else if (method === 'error') {
      const detail = z.object({ error: z.unknown() }).parse(params);
      failure = failureCode(detail.error) ?? 'codex_request_failed';
      emit({ type: 'warning', message: failure });
    }
  }
  function interrupt() {
    if (done || canceling) return;
    canceling = true;
    authority?.close();
    approvals.clear();
    scope.setTimeout(() => {
      void transport.close('interrupt_timeout');
    }, timeoutMs);
    if (started) sendInterrupt();
  }
  function sendInterrupt() {
    void transport
      .request('turn/interrupt', { threadId, turnId: route.turnId }, z.object({}))
      .catch(() => {
        if (!done) void transport.close('interrupt_failed');
      });
  }
  async function steer(value: Input) {
    const input = engineInputSchema.parse(value);
    if (!started || done || canceling || input.type !== 'steer' || input.turnId !== route.turnId)
      throw new Error('inactive_turn');
    const result = await transport.request(
      'turn/steer',
      {
        threadId,
        expectedTurnId: route.turnId,
        clientUserMessageId: input.messageId,
        input: [{ type: 'text', text: input.text }],
      },
      z.object({ turnId: nativeId }),
    );
    if (result.turnId !== route.turnId) {
      await transport.close('steer_mismatch');
      throw new Error('steer_mismatch');
    }
  }
  async function* events(): AsyncGenerator<EngineEvent, void> {
    while (!done || queue.length) {
      const event = queue.shift();
      if (event) {
        bytes -= Buffer.byteLength(JSON.stringify(event.payload));
        yield event;
      } else
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
    }
  }
  return {
    receive,
    steer,
    interrupt,
    events,
    reply: approvals.reply,
    approvalKind: approvals.approvalKind,
    disconnect(reason: string) {
      emit({ type: 'finished', status: 'interrupted', reason });
    },
    get done() {
      return done;
    },
  };
}
