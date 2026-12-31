/**
 * @file 把 ACP 当前轮的文本、操作、权限与取消回执映射为路由事件。
 * @implementation 一条连接只消费一次 prompt。按原生会话、操作、参数及本地轮次核验单次回复，拒绝未知操作与过期许可。
 * @updated 2027-01-01T03:05:05+08:00
 */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type {
  ClientConnection,
  ClientRequestContext,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import { z } from 'zod';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import {
  engineApprovalReplySchema,
  engineInputSchema,
  type EngineEvent,
} from '#shared/sessions/interop/index.js';
import { identifier } from '#shared/sessions/interop/binding.js';
import type { EngineContext, EngineSession, Request } from '../router/types.js';
import type { Bridge } from './bridge.js';
import { AcpError, diagnostic, readConfig, reason } from './profile.js';

export const cancelled = { outcome: { outcome: 'cancelled' } } as const;
const finished = z.object({
  stopReason: z.enum(['end_turn', 'cancelled', 'max_turn_requests', 'max_tokens', 'refusal']),
});
type Pending = { request: Request; settle: (decision?: 'allow' | 'deny') => boolean };
export function createTurn(
  context: EngineContext,
  sessionId: string,
  connection: ClientConnection,
  bridge: Bridge,
) {
  const { run, binding } = context;
  const route = {
    sessionId: binding.sessionId,
    runId: run.id,
    turnId: randomUUID(),
    generation: binding.generation,
  };
  const scope = new ResourceScope();
  const queue: EngineEvent[] = [];
  const active = new Map<string, unknown>();
  const seen = new Set<string>();
  const requested = new Set<string>();
  const granted = new Set<string>();
  let pending: Pending | undefined;
  let wake: (() => void) | undefined;
  let seq = 0,
    bytes = 0;
  let opening = false,
    started = false,
    done = false,
    cancelling = false;
  function emit(payload: EngineEvent['payload']) {
    if (done) return;
    if (payload.type === 'finished') {
      done = true;
      pending?.settle();
      scope.dispose();
      for (const id of active.keys()) bridge.release(id);
    } else {
      bytes += Buffer.byteLength(JSON.stringify(payload));
      if (queue.length >= 256 || bytes > 2 * 1024 * 1024) {
        interrupt('queue_overflow');
        return;
      }
    }
    queue.push({ ...route, seq: ++seq, payload });
    wake?.();
    wake = undefined;
  }
  function interrupt(cause: string) {
    emit({ type: 'finished', status: 'interrupted', reason: cause });
    connection.close();
  }
  function cancel() {
    if (cancelling || done) return;
    cancelling = true;
    pending?.settle();
    for (const id of active.keys()) bridge.release(id);
    scope.setTimeout(() => interrupt('cancel_timeout'), 3000);
    void connection.agent
      .notify('session/cancel', { sessionId })
      .catch(() => interrupt('disconnected'));
  }
  function update({ sessionId: target, update }: SessionNotification) {
    if (
      done ||
      cancelling ||
      target !== sessionId ||
      (!started && update.sessionUpdate !== 'config_option_update')
    )
      return;
    try {
      context.verifyCurrent();
      switch (update.sessionUpdate) {
        case 'config_option_update': {
          const selected = readConfig(update);
          if (selected.current !== run.config.model || !selected.models.includes(run.config.model))
            interrupt('unsafe_policy');
          break;
        }
        case 'agent_message_chunk':
          if (update.content.type === 'text')
            emit({ type: 'message.delta', itemId: route.turnId, text: update.content.text });
          break;
        case 'tool_call': {
          const itemId = identifier.parse(update.toolCallId);
          if (seen.size >= 512 || seen.has(itemId)) return interrupt('invalid_tool_call');
          seen.add(itemId);
          if (
            update.title !== 'atelier-' + diagnostic ||
            update.kind !== 'other' ||
            update.status !== 'pending' ||
            update._meta ||
            update.name
          ) {
            emit({ type: 'warning', message: 'acp_unsupported_tool' });
            return;
          }
          active.set(itemId, update.rawInput);
          emit({ type: 'operation.started', itemId, name: 'atelier-' + diagnostic });
          break;
        }
        case 'tool_call_update': {
          const itemId = update.toolCallId;
          if (!active.has(itemId)) return;
          if (
            update.rawInput !== undefined &&
            !isDeepStrictEqual(update.rawInput, active.get(itemId))
          )
            return interrupt('tool_changed');
          if (update.status === 'completed' || update.status === 'failed') {
            if (pending?.request.itemId === itemId) pending.settle();
            active.delete(itemId);
            bridge.release(itemId);
            emit({
              type: 'operation.finished',
              itemId,
              status: !granted.has(itemId)
                ? 'denied'
                : update.status === 'completed'
                  ? 'succeeded'
                  : 'failed',
            });
          }
          break;
        }
      }
    } catch {
      interrupt('invalid_update');
    }
  }
  function permission({
    params,
    signal,
  }: ClientRequestContext<RequestPermissionRequest>):
    | RequestPermissionResponse
    | Promise<RequestPermissionResponse> {
    const { toolCall, options } = params;
    const { toolCallId: itemId, rawInput } = toolCall;
    if (
      !started ||
      cancelling ||
      done ||
      pending ||
      signal.aborted ||
      params.sessionId !== sessionId ||
      params._meta ||
      toolCall._meta ||
      toolCall.name ||
      toolCall.content ||
      toolCall.locations ||
      toolCall.kind !== 'other' ||
      toolCall.title !== diagnostic ||
      toolCall.status !== 'pending' ||
      !active.has(itemId) ||
      !isDeepStrictEqual(rawInput, active.get(itemId)) ||
      requested.has(itemId) ||
      options.filter((o) => o.optionId === 'allow_once').length !== 1 ||
      !options.some((o) => o.kind === 'allow_once' && o.optionId === 'allow_once')
    )
      return cancelled;
    requested.add(itemId);
    const summary = 'atelier-' + diagnostic + ' ' + JSON.stringify(rawInput);
    if (
      summary.length > 4096 ||
      redactSecrets(summary, 'checkpoint') !== summary ||
      /[\p{Cc}\p{Cf}]/u.test(summary)
    )
      return cancelled;
    try {
      bridge.check(rawInput);
    } catch {
      return cancelled;
    }
    const request: Request = {
      type: 'approval.request',
      itemId,
      origin: 'native',
      requestId: randomUUID(),
      summary,
    };
    return new Promise((resolve) => {
      const timer = new ResourceScope();
      const stop = () => settle();
      function settle(decision?: 'allow' | 'deny') {
        pending = undefined;
        timer.dispose();
        if (decision === 'allow' && !done && !cancelling && !signal.aborted) {
          try {
            bridge.authorize(itemId, rawInput);
            granted.add(itemId);
          } catch {
            resolve(cancelled);
            return false;
          }
          resolve({ outcome: { outcome: 'selected', optionId: 'allow_once' } });
          return true;
        }
        resolve(cancelled);
        return decision === 'deny';
      }
      timer.setTimeout(stop, 120000);
      signal.addEventListener('abort', stop, { once: true });
      timer.add(() => signal.removeEventListener('abort', stop));
      pending = { request, settle };
      emit(request);
    });
  }
  function reply(value: Parameters<EngineSession['reply']>[0]) {
    const answer = engineApprovalReplySchema.safeParse(value);
    if (!answer.success || !pending) return false;
    const { origin, itemId, requestId } = pending.request;
    const { decision, ...target } = answer.data;
    return (
      isDeepStrictEqual(target, { ...route, origin, itemId, requestId }) && pending.settle(decision)
    );
  }
  const events: EngineSession['run'] = async function* (runId, raw, signal) {
    const input = engineInputSchema.parse(raw);
    if (
      opening ||
      started ||
      done ||
      input.type !== 'start' ||
      runId !== run.id ||
      input.model !== run.config.model ||
      Buffer.byteLength(input.text) > 512 * 1024 ||
      /^\s*[!/]|(?:^|\s)@\S/u.test(input.text)
    )
      throw new AcpError('invalid_input');
    opening = true;
    const stopped = AbortSignal.any([signal, context.signal]);
    await context.verifyDispatch();
    stopped.throwIfAborted();
    if (done || connection.signal.aborted) throw new AcpError('disconnected');
    started = true;
    opening = false;
    stopped.addEventListener('abort', cancel, { once: true });
    scope.add(() => stopped.removeEventListener('abort', cancel));
    emit({ type: 'started' });
    void connection.agent
      .request('session/prompt', { sessionId, prompt: [{ type: 'text', text: input.text }] })
      .then((value) => {
        const { stopReason } = finished.parse(value);
        if (stopReason === 'cancelled') emit({ type: 'finished', status: 'stopped' });
        else if (cancelling) interrupt('cancel_unconfirmed');
        else if (stopReason === 'end_turn') emit({ type: 'finished', status: 'completed' });
        else emit({ type: 'finished', status: 'failed', reason: stopReason });
      })
      .catch((error) => interrupt(reason(error)));
    try {
      while (!done || queue.length) {
        const event = queue.shift();
        if (event) yield event;
        else
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
      }
    } finally {
      if (!done) interrupt('abandoned_turn');
    }
  };
  return {
    run: events,
    update,
    permission,
    reply,
    prepareApproval: (request: Request) =>
      isDeepStrictEqual(request, pending?.request) ? ('mcp' as const) : undefined,
    close: () => {
      if (!done) interrupt('closed');
    },
  };
}
