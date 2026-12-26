/**
 * @file 封装 push 模式 LSP 诊断的等待队列与 AbortSignal 取消控制。
 * @implementation 从 client/diagnostics.ts 拆出，独立管理诊断唤醒等待者集合与超时清理。
 * @updated 2026-12-26T08:15:00-06:00
 */
import { AppError } from '#shared/errors.js';

export function waitForPushDiagnosticWake(
  diagnosticWaiters: Map<string, Set<() => void>>,
  relativePath: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolveWait, rejectWait) => {
    const cleanup = () => {
      clearTimeout(timer);
      const waiters = diagnosticWaiters.get(relativePath);
      if (waiters) {
        waiters.delete(onWake);
        if (waiters.size === 0) diagnosticWaiters.delete(relativePath);
      }
      signal?.removeEventListener('abort', onAbort);
    };
    const onWake = () => {
      cleanup();
      resolveWait();
    };
    const onAbort = () => {
      cleanup();
      rejectWait(new AppError('LSP_ABORTED', 'LSP 诊断等待已取消', 499));
    };
    const timer = setTimeout(onWake, Math.max(50, Math.min(timeoutMs, 10_000)));
    timer.unref?.();
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    let set = diagnosticWaiters.get(relativePath);
    if (!set) {
      set = new Set();
      diagnosticWaiters.set(relativePath, set);
    }
    set.add(onWake);
  });
}
