/**
 * @file 交接已持久化的运行给执行器。
 * @implementation 持久化后启动执行器；启动失败时终结实时方案、记录运行失败并唤醒队列。
 * @updated 2026-11-30T04:01:45+08:00
 */
import { activeStatuses, now, type Run } from '../../../shared/types.js';
import type { Runner } from '../../infra/agent/agent.js';
import type { Store } from '../../store.js';
import { endLivePlan } from './live-plan-review.js';

export function startAcceptedRun(
  store: Pick<Store, 'get' | 'update' | 'event' | 'transaction'>,
  runner: Pick<Runner, 'start'>,
  wakeQueue: () => void,
  run: Run,
  ...input: Parameters<Runner['start']> extends [Run, ...infer Input] ? Input : never
): void {
  const startFailed = () => {
    const current = store.get('runs', run.id);
    if (activeStatuses.includes(current.status)) {
      const error = '无法启动本轮。请检查运行设置后重试。';
      store.transaction(() => {
        endLivePlan(store, current);
        store.update('runs', run.id, { status: 'failed', error, reason: error, endedAt: now() });
        store.event(run.id, run.sessionId, 'run.finished', { status: 'failed', reason: error });
      });
    }
  };
  try {
    const done = runner.start(run, ...input);
    if (done) void done.catch(startFailed).finally(wakeQueue);
  } catch {
    startFailed();
    wakeQueue();
  }
}
