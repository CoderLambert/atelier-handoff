/**
 * @file 提供基于 Node.js 原生 child_process.fork() 的外部插件隔离后端 Worker 宿主。
 * @implementation 按 (pluginId, projectId/global) 作用域隔离运行子进程，以净化最小环境变量、受限安装目录 cwd 与 --max-old-space-size=256 启动，通过 IPC JSON-RPC 调度并在超时、对应作用域停用或卸载时立即 SIGKILL 回收。
 * @updated 2026-12-17T00:10:00-08:00
 */
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { PluginLifecycleService } from '../types.js';

interface WorkerRpcResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code?: string; message?: string };
}

interface PendingWorkerCall {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

interface ActiveWorker {
  key: string;
  pluginId: string;
  projectId: string | null;
  installDir: string;
  child: ChildProcess;
  pending: Map<string, PendingWorkerCall>;
  unregisterLifecycle?: () => void;
}

export interface ExternalPluginWorkerHost {
  call(
    pluginId: string,
    method: string,
    params?: unknown,
    options?: { projectId?: string | null; timeoutMs?: number },
  ): Promise<unknown>;
  terminate(pluginId: string): void;
  terminateAll(): void;
  isRunning(pluginId: string): boolean;
}

export interface CreateExternalPluginWorkerHostOptions {
  lifecycle: PluginLifecycleService;
  defaultTimeoutMs?: number;
}

function workerKey(pluginId: string, projectId?: string | null): string {
  return `${pluginId}::${projectId ? `project:${projectId}` : 'global'}`;
}

function isWorkerRpcResponse(value: unknown): value is WorkerRpcResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string' &&
    typeof (value as { ok?: unknown }).ok === 'boolean'
  );
}

export function createExternalPluginWorkerHost(
  options: CreateExternalPluginWorkerHostOptions,
): ExternalPluginWorkerHost {
  const { lifecycle, defaultTimeoutMs = 10_000 } = options;
  const workers = new Map<string, ActiveWorker>();
  const pendingSpawns = new Map<string, Promise<ActiveWorker>>();
  const spawnEpoch = new Map<string, number>();

  function rejectAllPending(worker: ActiveWorker, error: Error): void {
    for (const call of worker.pending.values()) {
      clearTimeout(call.timer);
      call.reject(error);
    }
    worker.pending.clear();
  }

  function killWorkerByKey(key: string, pluginId: string, reason?: Error): void {
    spawnEpoch.set(key, (spawnEpoch.get(key) ?? 0) + 1);
    pendingSpawns.delete(key);
    const worker = workers.get(key);
    if (!worker) return;
    workers.delete(key);
    worker.unregisterLifecycle?.();
    rejectAllPending(
      worker,
      reason ??
        new AppError('PLUGIN_WORKER_TERMINATED', `插件「${pluginId}」后台进程已终止。`, 503),
    );
    try {
      worker.child.kill('SIGKILL');
    } catch {
      // Child may already have exited.
    }
  }

  function killPluginWorkers(pluginId: string, reason?: Error): void {
    const prefix = `${pluginId}::`;
    const keys = new Set<string>();
    for (const key of workers.keys()) {
      if (key.startsWith(prefix)) keys.add(key);
    }
    for (const key of pendingSpawns.keys()) {
      if (key.startsWith(prefix)) keys.add(key);
    }
    for (const key of keys) {
      killWorkerByKey(key, pluginId, reason);
    }
  }

  async function ensureWorker(pluginId: string, projectId?: string | null): Promise<ActiveWorker> {
    const normalizedProjectId = projectId ?? null;
    const key = workerKey(pluginId, normalizedProjectId);
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到外部插件「${pluginId}」。`, 404);
    }
    if (!record.grantedPermissions.includes('backend-worker') || !record.manifest.serverEntry) {
      throw new AppError(
        'PLUGIN_PERMISSION_DENIED',
        `插件「${pluginId}」未声明或未获得 backend-worker 权限。`,
        403,
      );
    }

    const existing = workers.get(key);
    if (existing && existing.installDir === record.installDir && existing.child.connected) {
      return existing;
    }
    if (existing) {
      killWorkerByKey(key, pluginId);
    }

    const inflight = pendingSpawns.get(key);
    if (inflight) {
      return inflight;
    }

    const expectedEpoch = spawnEpoch.get(key) ?? 0;
    const serverEntry = record.manifest.serverEntry;
    const spawnPromise = (async (): Promise<ActiveWorker> => {
      const realRoot = await realpath(record.installDir);
      const scriptPath = await realpath(join(realRoot, ...serverEntry.split('/')));
      if (scriptPath !== realRoot && !scriptPath.startsWith(`${realRoot}${sep}`)) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', 'Worker 入口路径超出插件安装目录。', 403);
      }
      if ((spawnEpoch.get(key) ?? 0) !== expectedEpoch) {
        throw new AppError('PLUGIN_WORKER_TERMINATED', `插件「${pluginId}」后台进程已终止。`, 503);
      }
      if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
        throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
      }

      const sanitizedEnv: NodeJS.ProcessEnv = {
        PATH: process.env.PATH ?? '',
        NODE_ENV: process.env.NODE_ENV ?? 'production',
        ATELIER_PLUGIN_ID: pluginId,
      };

      const child = fork(scriptPath, [], {
        cwd: realRoot,
        env: sanitizedEnv,
        execArgv: ['--max-old-space-size=256'],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });

      const active: ActiveWorker = {
        key,
        pluginId,
        projectId: normalizedProjectId,
        installDir: record.installDir,
        child,
        pending: new Map(),
      };

      active.unregisterLifecycle = lifecycle.registerHooks(pluginId, {
        onDisabled: (ctx) => {
          if (normalizedProjectId === null) {
            if (!ctx.projectId) {
              killWorkerByKey(key, pluginId);
            }
            return;
          }
          if (ctx.shouldAffectProject(normalizedProjectId)) {
            killWorkerByKey(key, pluginId);
          }
        },
      });

      child.on('message', (message) => {
        if (!isWorkerRpcResponse(message)) return;
        const call = active.pending.get(message.id);
        if (!call) return;
        active.pending.delete(message.id);
        clearTimeout(call.timer);
        if (message.ok) {
          call.resolve(message.result);
        } else {
          call.reject(
            new AppError(
              message.error?.code || 'PLUGIN_WORKER_ERROR',
              message.error?.message || '插件后端 Worker 执行失败。',
              500,
            ),
          );
        }
      });

      child.on('exit', () => {
        if (workers.get(key) === active) {
          workers.delete(key);
          active.unregisterLifecycle?.();
          rejectAllPending(
            active,
            new AppError('PLUGIN_WORKER_EXITED', `插件「${pluginId}」后台进程意外退出。`, 502),
          );
        }
      });

      workers.set(key, active);
      return active;
    })();

    pendingSpawns.set(key, spawnPromise);
    try {
      return await spawnPromise;
    } finally {
      if (pendingSpawns.get(key) === spawnPromise) {
        pendingSpawns.delete(key);
      }
    }
  }

  async function call(
    pluginId: string,
    method: string,
    params?: unknown,
    callOptions?: { projectId?: string | null; timeoutMs?: number },
  ): Promise<unknown> {
    const normalizedProjectId = callOptions?.projectId ?? null;
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    const worker = await ensureWorker(pluginId, normalizedProjectId);
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    const timeoutMs = callOptions?.timeoutMs ?? defaultTimeoutMs;
    const id = randomUUID();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const timeoutError = new AppError(
          'PLUGIN_WORKER_TIMEOUT',
          `插件「${pluginId}」Worker 调用「${method}」超时（${timeoutMs}ms），已强制终止进程。`,
          504,
        );
        killWorkerByKey(worker.key, pluginId, timeoutError);
      }, timeoutMs);

      worker.pending.set(id, { resolve, reject, timer });
      try {
        worker.child.send({ id, method, params: params ?? null });
      } catch (error) {
        clearTimeout(timer);
        worker.pending.delete(id);
        reject(
          error instanceof Error
            ? error
            : new AppError('PLUGIN_WORKER_IPC_ERROR', '无法向插件 Worker 发送消息。', 502),
        );
      }
    });
  }

  return {
    call,
    terminate: (pluginId) => killPluginWorkers(pluginId),
    terminateAll: () => {
      const keys = new Set([...workers.keys(), ...pendingSpawns.keys()]);
      for (const key of keys) {
        const sepIdx = key.indexOf('::');
        const pluginId = sepIdx >= 0 ? key.slice(0, sepIdx) : key;
        killWorkerByKey(key, pluginId);
      }
    },
    isRunning: (pluginId) => {
      for (const worker of workers.values()) {
        if (worker.pluginId === pluginId) return true;
      }
      return false;
    },
  };
}
