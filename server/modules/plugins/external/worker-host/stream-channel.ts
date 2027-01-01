/**
 * @file 外部插件 Tier 2 多路复用流式通道控制器。
 * @implementation 建连前后复核受信权限和进程版本，负责 stream.open 建连、256 KiB Credit 窗口 ack 确认与 stream.cancel 取消。
 * @updated 2027-01-01T03:08:55+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  assertWorkerRevision,
  assertWorkerMethodOrigin,
  sendSafe,
  type ActiveWorker,
  type ActiveWorkerStream,
  type PluginWorkerStreamHandle,
  type PluginWorkerStreamHandlers,
  type WorkerHostRuntimeConfig,
} from './types.js';

export function createWorkerStreamChannel(options: {
  config: WorkerHostRuntimeConfig;
  ensureWorker: (pluginId: string, projectId?: string | null) => Promise<ActiveWorker>;
}) {
  const { config, ensureWorker } = options;
  const { lifecycle, streamWindowBytes, now } = config;

  async function openStream(
    pluginId: string,
    request: {
      streamId?: string;
      method: string;
      params?: unknown;
      projectId?: string | null;
    },
    handlers: PluginWorkerStreamHandlers,
  ): Promise<PluginWorkerStreamHandle> {
    const normalizedProjectId = request.projectId ?? null;
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到外部插件「${pluginId}」。`, 404);
    }
    if (record.trustLevel !== 'trusted-host') {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        '多路复用流式通道仅向受信宿主（trusted-host）插件开放。',
        403,
      );
    }
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }

    assertWorkerMethodOrigin(lifecycle, pluginId, request.method);
    const worker = await ensureWorker(pluginId, normalizedProjectId);
    const latest = assertWorkerRevision(lifecycle, pluginId, normalizedProjectId, worker);
    if (
      !worker.isTier2 ||
      latest.trustLevel !== 'trusted-host' ||
      latest.packageDigest !== record.packageDigest ||
      latest.installDir !== record.installDir
    )
      throw new AppError('PLUGIN_PACKAGE_CHANGED', '插件流式通道版本已变更，请重试。', 409);
    assertWorkerMethodOrigin(lifecycle, pluginId, request.method);
    const streamId = request.streamId?.trim() || `stream-${randomUUID()}`;
    if (worker.streams.has(streamId)) {
      throw new AppError('INVALID_INPUT', `流标识符「${streamId}」已处于打开状态。`, 409);
    }

    const entry: ActiveWorkerStream = {
      streamId,
      unackedBytes: 0,
      handlers,
    };
    worker.streams.set(streamId, entry);
    worker.lastActiveAt = now();

    if (
      !sendSafe(worker.child, {
        kind: 'stream.open',
        streamId,
        method: request.method,
        params: request.params ?? null,
        windowBytes: streamWindowBytes,
      })
    ) {
      worker.streams.delete(streamId);
      throw new AppError('PLUGIN_WORKER_IPC_ERROR', '无法向插件 Worker 发起流连接。', 502);
    }

    return {
      streamId,
      ack(bytes: number) {
        const current = worker.streams.get(streamId);
        if (!current) return;
        const delta = Math.max(0, Math.trunc(bytes));
        if (delta <= 0) return;
        const credited = Math.min(current.unackedBytes, delta);
        current.unackedBytes -= credited;
        worker.lastActiveAt = now();
        if (credited > 0) {
          sendSafe(worker.child, { kind: 'stream.ack', streamId, bytes: credited });
        }
      },
      cancel() {
        if (!worker.streams.delete(streamId)) return;
        worker.lastActiveAt = now();
        sendSafe(worker.child, { kind: 'stream.cancel', streamId });
      },
    };
  }

  return { openStream };
}
