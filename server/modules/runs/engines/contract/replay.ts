/**
 * @file 提供按需拉取、支持取消的离线会话引擎替身。
 * @implementation 每次回放使用独立游标，按完整轮次归属筛选样本，忽略已处理序号与首个终态后的事件。
 * @updated 2027-01-01T01:51:12+08:00
 */
import {
  engineEventSchema,
  engineTurnSchema,
  type EngineEvent,
  type EngineTurn,
} from '#shared/sessions/interop/index.js';

export function createReplayEngine(frames: readonly unknown[]) {
  const events = frames.map((frame) => engineEventSchema.parse(frame));
  return {
    async *run(target: EngineTurn, signal: AbortSignal): AsyncGenerator<EngineEvent, void> {
      const turn = engineTurnSchema.parse(target);
      let seq = 0;
      for (const event of events) {
        if (signal.aborted) break;
        if (
          event.sessionId !== turn.sessionId ||
          event.runId !== turn.runId ||
          event.generation !== turn.generation ||
          event.turnId !== turn.turnId ||
          event.seq <= seq
        )
          continue;
        seq = event.seq;
        yield { ...event, payload: { ...event.payload } };
        if (event.payload.type === 'finished') return;
      }
      // A truncated fixture models a disconnected transport, never a successful completion.
      yield {
        ...turn,
        seq: seq + 1,
        payload: { type: 'finished', status: signal.aborted ? 'stopped' : 'interrupted' },
      };
    },
  };
}

/** Named frames allow callers to interleave multiple sessions and inject late notifications. */
export function createTurnFixture(target: EngineTurn, text: string) {
  const route = engineTurnSchema.parse(target);
  return {
    start: { ...route, seq: 1, payload: { type: 'started' } },
    delta: { ...route, seq: 2, payload: { type: 'message.delta', itemId: 'message-1', text } },
    end: { ...route, seq: 3, payload: { type: 'finished', status: 'completed' } },
  } satisfies Record<string, EngineEvent>;
}
