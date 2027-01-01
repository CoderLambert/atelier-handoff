/**
 * @file 将受控引擎子线程映射到独立的本轮子任务记录。
 * @implementation 原生线程号仅驻留内存。恢复创建新周期，单项停止在异步边界复核归属，父轮关闭时终结未决记录。
 * @updated 2027-01-01T20:35:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError, now, type Run } from '#shared/types.js';
import type { Store } from '#server/store.js';
import type { EngineEvent } from '#shared/sessions/interop/index.js';
import type { EngineContext } from './types.js';

type State = Extract<EngineEvent['payload'], { type: 'subagent.state' }>;
type Cycle = {
  id: string;
  itemId: string;
  ended: false | 'completed' | 'interrupted' | 'stopped' | 'failed';
  pending: boolean;
  stopping: boolean;
  summary: string | null;
};
const lifecycle = {
  pendingInit: 'running',
  running: 'running',
  completed: 'completed',
  notFound: 'interrupted',
  interrupted: 'interrupted',
  shutdown: 'stopped',
  errored: 'failed',
} as const;
export function nativeChildren(store: Store, run: Run, clean: (text: string) => string) {
  const current = new Map<string, Cycle>();
  const owners = new Map<string, Cycle>();
  const seen = new Set<string>();
  let count = 0;
  let closed = false;
  function finish(
    cycle: Cycle,
    status: 'completed' | 'interrupted' | 'stopped' | 'failed',
    summary: string | null,
  ) {
    if (cycle.ended) return;
    store.finishSubagent(cycle.id, run.id, status, summary);
    cycle.ended = status;
  }
  function accept(state: State) {
    if (closed) return;
    const { threadId, action, status, itemId } = state;
    const message = state.message ? clean(state.message).slice(0, 2000) : null;
    const key = JSON.stringify([threadId, itemId, action, status, message]);
    if (seen.has(key)) return;
    if (seen.size >= 4096) throw new Error('subagent_event_limit');
    seen.add(key);
    let cycle = current.get(threadId);
    const itemKey = JSON.stringify([threadId, itemId]);
    const owner = owners.get(itemKey);
    if (owner && (owner.ended || owner !== cycle)) return;
    if (
      cycle?.ended &&
      !['resumeAgent', 'followupTask', 'sendInput', 'sendMessage'].includes(action)
    )
      return;
    if (!cycle || cycle.ended) {
      if (++count > 256) throw new Error('subagent_limit');
      cycle = {
        pending: status === 'pendingInit',
        itemId,
        id: randomUUID(),
        ended: false,
        stopping: false,
        summary: message,
      };
      store.startSubagent({
        id: cycle.id,
        sessionId: run.sessionId,
        runId: run.id,
        kind: 'worker',
        title: 'Codex · ' + count,
        status: 'running',
        startedAt: now(),
        summary: message,
        endedAt: null,
      });
      current.set(threadId, cycle);
    }
    owners.set(itemKey, cycle);
    const outcome = lifecycle[status];
    if (outcome !== 'running') {
      finish(
        cycle,
        outcome === 'interrupted' &&
          status === 'interrupted' &&
          (cycle.stopping || action === 'interruptAgent')
          ? 'stopped'
          : outcome,
        message ?? cycle.summary,
      );
    } else if ((message && message !== cycle.summary) || (cycle.pending && status === 'running')) {
      const next = message ?? cycle.summary;
      const id = cycle.id;
      store.transaction(() => {
        const subagent = store.repos.subagents.progress(id, run.id, next);
        if (subagent)
          store.event(run.id, run.sessionId, 'subagent.progress', { subagent, phase: status });
      });
      cycle.summary = next;
      if (status === 'running') cycle.pending = false;
    }
  }
  function unavailable(): never {
    throw new AppError('SUBAGENT_STOP_UNAVAILABLE', '当前无法确认子任务的活动轮次。', 409);
  }
  return {
    accept,
    async stop(
      id: string,
      context: EngineContext,
      interrupt: (thread: string, itemId: string) => Promise<void>,
    ) {
      const target = [...current].find(([, child]) => child.id === id);
      if (!target || closed || context.signal.aborted)
        throw new AppError('SUBAGENT_NOT_ACTIVE', '子任务已结束或无法停止。', 409);
      const [thread, cycle] = target;
      if (cycle.ended || cycle.stopping || thread === context.binding.nativeSessionId)
        unavailable();
      cycle.stopping = true;
      try {
        await context.verifyDispatch();
        if (closed || context.signal.aborted || cycle.ended || current.get(thread) !== cycle)
          unavailable();
        await interrupt(thread, cycle.itemId);
        if (closed || context.signal.aborted || current.get(thread) !== cycle) unavailable();
        if (cycle.ended && cycle.ended !== 'stopped') unavailable();
        context.verifyCurrent();
        finish(cycle, 'stopped', cycle.summary);
      } catch {
        unavailable();
      } finally {
        cycle.stopping = false;
      }
    },
    close() {
      closed = true;
      for (const cycle of current.values()) finish(cycle, 'interrupted', cycle.summary);
      current.clear();
      seen.clear();
      owners.clear();
    },
  };
}
