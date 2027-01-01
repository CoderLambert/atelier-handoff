/**
 * @file 插件 Hook 的剩余时间与取消管理。
 * @implementation 在共享截止时间内调用 Worker，超时、主动取消或迟到回执都只清理一次。
 * @updated 2027-01-01T01:07:00+08:00
 */
import type { ExternalPluginWorkerHost } from './worker-host.js';

export class PluginHookBudgetTimeoutError extends Error {}

export function callWorkerWithinBudget(
  workerHost: Pick<ExternalPluginWorkerHost, 'call'>,
  pluginId: string,
  method: string,
  params: unknown,
  projectId: string,
  remainingMs: number,
  signal?: AbortSignal,
): Promise<unknown> {
  if (signal?.aborted) {
    return Promise.reject(new Error('Run aborted'));
  }
  const boundedTimeout = Math.max(1, Math.floor(remainingMs));
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('Run aborted'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      reject(
        new PluginHookBudgetTimeoutError(
          `Plugin hook "${pluginId}.${method}" exceeded ${boundedTimeout}ms budget`,
        ),
      );
    }, boundedTimeout);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });

    workerHost.call(pluginId, method, params, { projectId, timeoutMs: boundedTimeout }).then(
      (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}
