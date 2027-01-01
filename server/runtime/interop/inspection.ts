/**
 * @file 合并相同引擎范围内的并发只读探测。
 * @implementation 每个调用者独立取消，最后一个等待者离开时中断底层探测并释放记录。
 * @updated 2027-01-01T21:32:00+08:00
 */
import type { InteropEngine } from '#shared/sessions/interop/http.js';

interface Inspection {
  controller: AbortController;
  result: Promise<InteropEngine>;
  waiters: number;
}

export function sharedEngineInspection() {
  const pending = new Map<string, Inspection>();
  return async (
    key: string,
    signal: AbortSignal,
    inspect: (signal: AbortSignal) => Promise<InteropEngine>,
  ) => {
    signal.throwIfAborted();
    let active = pending.get(key);
    if (!active) {
      const controller = new AbortController();
      const result = inspect(controller.signal).finally(() => {
        if (pending.get(key)?.result === result) pending.delete(key);
      });
      active = { controller, result, waiters: 0 };
      pending.set(key, active);
    }
    const entry = active;
    entry.waiters++;
    let onAbort: (() => void) | undefined;
    try {
      return await new Promise<InteropEngine>((resolve, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        void entry.result.then(resolve, reject);
        if (signal.aborted) onAbort();
      });
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
      entry.waiters--;
      if (!entry.waiters && pending.get(key) === entry) {
        pending.delete(key);
        entry.controller.abort();
      }
    }
  };
}
