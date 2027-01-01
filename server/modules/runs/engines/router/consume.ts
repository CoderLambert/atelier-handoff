/**
 * @file 将原生事件与实时输入限定在同一会话、运行、代次和原生轮次。
 * @implementation 仅接收服务端已确认的首轮，忽略重复和错投。插话由目标轮确认，停止后只接受终态。
 * @updated 2027-01-01T20:35:00+08:00
 */
import { AppError } from '#shared/types.js';
import {
  engineEventSchema,
  engineInputSchema,
  type EngineEvent,
  type EngineTurn,
} from '#shared/sessions/interop/index.js';
import type { LiveRun } from '#server/modules/runs/runner/types.js';
import type { createTrace } from './trace.js';
import { createApprovals } from './approvals.js';
import type { EngineContext, EngineSession } from './types.js';

function bindSteer(
  live: LiveRun,
  context: EngineContext,
  session: EngineSession,
  trace: ReturnType<typeof createTrace>,
  route: EngineTurn,
) {
  const steer = session.steer?.bind(session);
  if (!session.capabilities.steer || !steer) return;
  let busy = false;
  const ready = () => !context.signal.aborted && context.host.getCurrentRun().status === 'running';
  live.canInsertNow = ready;
  live.hasLiveInputSlot = () => !busy && ready();
  live.insert = async (message) => {
    if (busy || !ready() || message.priority === 'next' || message.canDispatch?.() === false)
      throw new AppError('LIVE_INPUT_UNAVAILABLE', '本轮无法插入消息。', 409);
    busy = true;
    try {
      const input = engineInputSchema.parse({
        type: 'steer',
        turnId: route.turnId,
        messageId: message.id,
        text: message.text,
      });
      await context.verifyDispatch();
      if (!ready() || message.canDispatch?.() === false)
        throw new AppError('QUEUE_CHANGED', '队列或执行范围已变化。', 409);
      message.dispatched();
      context.verifyCurrent();
      await steer(input);
      context.verifyCurrent();
      trace.insert(message.id, message.text);
      message.confirmed();
    } catch (error) {
      message.released();
      throw error;
    } finally {
      busy = false;
    }
  };
}

export async function consume(
  context: EngineContext,
  live: LiveRun,
  session: EngineSession,
  trace: ReturnType<typeof createTrace>,
  text: string,
  messageId: string,
  fail: (reason: Error) => void,
) {
  const { run, binding, signal } = context;
  const input = engineInputSchema.parse({
    type: 'start',
    messageId,
    text,
    model: run.config.model,
  });
  const approvals = createApprovals(context, session, trace, fail);
  let seq = 0;
  let route: EngineTurn | undefined;
  let terminal: Extract<EngineEvent['payload'], { type: 'finished' }> | undefined;
  for await (const raw of session.run(run.id, input, signal)) {
    const {
      sessionId,
      runId,
      turnId,
      generation,
      payload,
      seq: next,
    } = engineEventSchema.parse(raw);
    if (
      sessionId !== run.sessionId ||
      runId !== run.id ||
      generation !== binding.generation ||
      (route && route.turnId !== turnId) ||
      next <= seq
    )
      continue;
    if (route && payload.type === 'started') continue;
    if (!route) {
      if (payload.type !== 'started' && payload.type !== 'finished') continue;
      route = { sessionId, runId, turnId, generation };
    }
    seq = next;
    if (!signal.aborted) context.verifyCurrent();
    if (payload.type === 'finished') {
      terminal = payload;
      break;
    }
    if (signal.aborted) continue;
    switch (payload.type) {
      case 'started':
        trace.event('engine.started', { ...route, engine: binding.engine });
        if (binding.engine === 'codex' && session.stopChild) {
          const stop = session.stopChild.bind(session);
          live.stopSubagent = (id) => trace.children.stop(id, context, stop);
        }
        bindSteer(live, context, session, trace, route);
        break;
      case 'approval.request':
        approvals.request(route, payload);
        break;
      default:
        if (payload.type === 'operation.finished') approvals.cancel(payload.itemId);
        trace.accept(payload, binding.engine === 'codex');
    }
  }
  return terminal;
}
