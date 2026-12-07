/**
 * @file 协调工作台主服务的有序关闭与开发热重启前置检查。
 * @implementation 集中管理事件解绑、子服务并行停机、连接排空与活动运行拦截，保持 server/app.ts 精简在行数红线内。
 * @updated 2026-12-07T07:10:00-06:00
 */
import type { Store } from '#server/store.js';

export interface AppShutdownDependencies {
  store: Pick<Store, 'repos' | 'close'>;
  hasWrites(): boolean;
  hasActiveTerminals(): boolean;
  stopListening(): Promise<void>;
  drainConnections(): Promise<void>;
  onBeforeClose(): void;
  shutdownTasks(): ReadonlyArray<unknown>;
  shutdownMcp(): Promise<void>;
  setShuttingDown(): void;
  isShuttingDown(): boolean;
}

export function createAppLifecycle(deps: AppShutdownDependencies) {
  let closing: Promise<void> | undefined;

  const close = () =>
    (closing ??= (async () => {
      deps.setShuttingDown();
      const networkClosed = deps.stopListening();
      deps.onBeforeClose();
      try {
        const results = await Promise.allSettled(deps.shutdownTasks());
        const failure = results.find((result) => result.status === 'rejected');
        if (failure?.status === 'rejected') throw failure.reason;
      } finally {
        await deps.drainConnections();
        await networkClosed;
        await deps.shutdownMcp();
        deps.store.close();
      }
    })());

  function prepareDevelopmentRestart(): boolean {
    if (deps.isShuttingDown() || deps.hasWrites() || deps.hasActiveTerminals()) return false;
    if (
      deps.store.repos.runs.listActive().length ||
      deps.store.repos.messageQueue.listHeads().length
    ) {
      return false;
    }
    deps.setShuttingDown();
    return true;
  }

  return { close, prepareDevelopmentRestart };
}
