/**
 * @file 外部插件 Worker 一次性 RPC 调用客户端。
 * @implementation 执行启用态/权限/摘要 TOCTOU 复核、AbortSignal 取消、Tier 1 超时强杀与 Tier 2 超时隔离，并上报 RPC 诊断指标。
 * @updated 2027-01-01T03:08:55+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type { WorkerDiagnosticsTracker } from './diagnostics.js';
import {
  assertWorkerRevision,
  assertWorkerMethodOrigin,
  MCP_WORKER_TOOL_ORIGIN,
  sendSafe,
  type ActiveWorker,
  type WorkerHostRuntimeConfig,
} from './types.js';

export function createWorkerRpcClient(options: {
  config: WorkerHostRuntimeConfig;
  diagnostics: WorkerDiagnosticsTracker;
  ensureWorker: (pluginId: string, projectId?: string | null) => Promise<ActiveWorker>;
  killWorkerByKey: (key: string, pluginId: string, reason?: Error, stopTag?: string) => void;
}) {
  const { config, diagnostics, ensureWorker, killWorkerByKey } = options;
  const { lifecycle, defaultTimeoutMs, now } = config;

  async function call(
    pluginId: string,
    method: string,
    params?: unknown,
    callOptions?: {
      projectId?: string | null;
      timeoutMs?: number;
      signal?: AbortSignal;
      expectedDigest?: string;
      origin?: typeof MCP_WORKER_TOOL_ORIGIN;
    },
  ): Promise<unknown> {
    const signal = callOptions?.signal;
    if (signal?.aborted) {
      throw new AppError('RUN_STOPPED', '运行已停止。', 409);
    }
    const normalizedProjectId = callOptions?.projectId ?? null;
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    assertWorkerMethodOrigin(lifecycle, pluginId, method, callOptions?.origin);
    const worker = await ensureWorker(pluginId, normalizedProjectId);
    if (signal?.aborted) {
      throw new AppError('RUN_STOPPED', '运行已停止。', 409);
    }
    const latestRecord = assertWorkerRevision(
      lifecycle,
      pluginId,
      normalizedProjectId,
      worker,
      callOptions?.origin,
    );
    assertWorkerMethodOrigin(lifecycle, pluginId, method, callOptions?.origin);
    if (callOptions?.expectedDigest && latestRecord.packageDigest !== callOptions.expectedDigest) {
      throw new AppError(
        'PLUGIN_PACKAGE_CHANGED',
        `插件「${pluginId}」包摘要已变更，当前调用已中止。`,
        409,
      );
    }
    const timeoutMs = callOptions?.timeoutMs ?? defaultTimeoutMs;
    const id = randomUUID();
    const startedAt = now();
    try {
      const result = await new Promise((resolve, reject) => {
        let sent = false;
        const cancelWorker = () => {
          if (sent && worker.isTier2) sendSafe(worker.child, { kind: 'rpc.cancel', id });
        };
        const onAbort = () => {
          const entry = worker.pending.get(id);
          if (!entry) return;
          cancelWorker();
          clearTimeout(entry.timer);
          worker.pending.delete(id);
          entry.reject(new AppError('RUN_STOPPED', '运行已停止。', 409));
        };
        const cleanupAbort = () => {
          signal?.removeEventListener('abort', onAbort);
        };
        const timer = setTimeout(() => {
          cleanupAbort();
          if (worker.isTier2) {
            const entry = worker.pending.get(id);
            if (!entry) return;
            cancelWorker();
            worker.pending.delete(id);
            entry.reject(
              new AppError(
                'PLUGIN_WORKER_TIMEOUT',
                `插件「${pluginId}」Worker 调用「${method}」超时（${timeoutMs}ms）。`,
                504,
              ),
            );
            return;
          }
          const timeoutError = new AppError(
            'PLUGIN_WORKER_TIMEOUT',
            `插件「${pluginId}」Worker 调用「${method}」超时（${timeoutMs}ms），已强制终止进程。`,
            504,
          );
          killWorkerByKey(worker.key, pluginId, timeoutError, 'rpc-timeout');
        }, timeoutMs);
        timer.unref?.();

        worker.pending.set(id, {
          resolve: (value) => {
            cleanupAbort();
            resolve(value);
          },
          reject: (error) => {
            cleanupAbort();
            reject(error);
          },
          timer,
        });
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
          if (signal.aborted) {
            onAbort();
            return;
          }
        }
        worker.lastActiveAt = now();
        sent = sendSafe(worker.child, { id, method, params: params ?? null });
        if (!sent) {
          cleanupAbort();
          clearTimeout(timer);
          worker.pending.delete(id);
          reject(new AppError('PLUGIN_WORKER_IPC_ERROR', '无法向插件 Worker 发送消息。', 502));
        }
      });
      const finishedAt = now();
      diagnostics.recordRpcDiagnostic(pluginId, finishedAt - startedAt, finishedAt);
      return result;
    } catch (error) {
      const finishedAt = now();
      diagnostics.recordRpcDiagnostic(pluginId, finishedAt - startedAt, finishedAt, error);
      throw error;
    }
  }

  return { call };
}
