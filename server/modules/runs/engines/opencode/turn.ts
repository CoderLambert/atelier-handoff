/**
 * @file 将 OpenCode 单次文本请求映射到有界的会话事件。
 * @implementation 恢复历史不进入本轮，按会话过滤，权限请求和工具事件均拒绝，解析本轮计数，取消超时关闭连接。
 * @updated 2027-01-01T20:45:00+08:00
 */
import { promptUsage } from '../router/native-usage.js';
import { acceptsText } from '#shared/sessions/interop/text-policy.js';
import { randomUUID } from 'node:crypto';
import type { ClientConnection, SessionNotification } from '@agentclientprotocol/sdk';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { engineInputSchema, type EngineEvent } from '#shared/sessions/interop/index.js';
import type { EngineContext, EngineSession } from '../router/types.js';
import { AcpError, reason } from '../acp/profile.js';
import { readModels } from './profile.js';

export function createTurn(
  context: EngineContext,
  sessionId: string,
  connection: ClientConnection,
) {
  const { binding, run } = context;
  const route = {
    sessionId: run.sessionId,
    runId: run.id,
    generation: binding.generation,
    turnId: randomUUID(),
  };
  const scope = new ResourceScope();
  let done = false,
    active = false,
    used = false,
    cancelling = false,
    seq = 0,
    bytes = 0;
  const queue: EngineEvent[] = [];
  let wake: (() => void) | undefined;
  function interrupt(reason: string) {
    if (done) return;
    emit({ type: 'finished', status: 'interrupted', reason });
    connection.close();
  }
  function emit(payload: EngineEvent['payload']) {
    if (done) return;
    if (payload.type === 'finished') {
      done = true;
      scope.dispose();
    } else if (
      queue.length >= 256 ||
      (payload.type === 'message.delta' &&
        (bytes += Buffer.byteLength(payload.text)) > 2 * 1024 * 1024)
    ) {
      interrupt('queue_overflow');
      return;
    }
    queue.push({ ...route, seq: ++seq, payload });
    wake?.();
    wake = undefined;
  }
  function update({ sessionId: target, update }: SessionNotification) {
    if (!active || target !== sessionId || done || cancelling) return;
    try {
      context.verifyCurrent();
      if (
        update.sessionUpdate === 'agent_message_chunk' &&
        update.content.type === 'text' &&
        update.content.text
      )
        emit({ type: 'message.delta', itemId: route.turnId, text: update.content.text });
      if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update')
        interrupt('unsafe_policy');
      if (
        update.sessionUpdate === 'config_option_update' &&
        readModels(update).current !== run.config.model
      )
        interrupt('model_unavailable');
    } catch {
      interrupt('unsafe_policy');
    }
  }
  function cancel() {
    if (done || cancelling) return;
    cancelling = true;
    scope.setTimeout(() => interrupt('cancel_timeout'), 3000);
    void connection.agent
      .notify('session/cancel', { sessionId })
      .catch(() => interrupt('disconnected'));
  }
  const events: EngineSession['run'] = async function* (runId, raw, signal) {
    const input = engineInputSchema.parse(raw);
    if (
      used ||
      runId !== run.id ||
      input.type !== 'start' ||
      input.model !== run.config.model ||
      !acceptsText('opencode', input.text)
    )
      throw new AcpError('invalid_input');
    used = true;
    const stopped = AbortSignal.any([signal, context.signal]);
    await context.verifyDispatch();
    stopped.throwIfAborted();
    if (done || connection.signal.aborted) throw new AcpError('disconnected');
    stopped.addEventListener('abort', cancel, { once: true });
    scope.add(() => stopped.removeEventListener('abort', cancel));
    active = true;
    emit({ type: 'started' });
    void connection.agent
      .request('session/prompt', { sessionId, prompt: [{ type: 'text', text: input.text }] })
      .then((response) => {
        const { stopReason } = response;
        const usage = promptUsage(response);
        if (!done && !cancelling && usage) emit(usage);
        if (stopReason === 'cancelled') emit({ type: 'finished', status: 'stopped' });
        else if (cancelling) interrupt('cancel_unconfirmed');
        else if (stopReason === 'end_turn') emit({ type: 'finished', status: 'completed' });
        else emit({ type: 'finished', status: 'failed', reason: stopReason });
      })
      .catch((error) => interrupt(reason(error)));
    try {
      while (!done || queue.length) {
        const next = queue.shift();
        if (next) yield next;
        else
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
      }
    } finally {
      interrupt('abandoned_turn');
    }
  };
  return { update, run: events, close: () => interrupt('closed') };
}
