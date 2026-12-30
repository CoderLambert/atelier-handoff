/**
 * @file examples/plugins/code-explorer-ide/src/worker/index.ts
 * @implementation Code Explorer IDE Worker IPC 入口：转发宿主调用结果、监听事件与 RPC/流请求。
 * @updated 2026-12-26
 */

import type { HostCallResultMessage } from '@atelier/plugin-sdk/worker';
import {
  normalizeWatchedRelPath,
  pendingWatchChanges,
  scheduleFlushWatchChanges,
  watchedFileSet,
} from './file-watcher.js';
import { handleRpc } from './rpc-handlers.js';
import { activeStreams, bridge } from './state.js';
import { handleStreamOpen } from './stream-handlers.js';

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

process.on('message', async (rawMsg: unknown) => {
  if (!rawMsg || typeof rawMsg !== 'object') return;
  const msg = rawMsg as Record<string, unknown>;
  if (msg.kind === 'host-event' && msg.service === 'fs.watch') {
    const data =
      msg.data && typeof msg.data === 'object' ? (msg.data as Record<string, unknown>) : null;
    const changedPath = normalizeWatchedRelPath(data?.path);
    if (changedPath && watchedFileSet.has(changedPath)) {
      const eventType = data?.eventType === 'rename' ? 'rename' : 'change';
      pendingWatchChanges.set(changedPath, eventType);
      scheduleFlushWatchChanges();
    }
    return;
  }
  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    const rawError =
      msg.error && typeof msg.error === 'object' ? (msg.error as Record<string, unknown>) : null;
    const error = rawError
      ? {
          ...(typeof rawError.code === 'string' ? { code: rawError.code } : {}),
          ...(typeof rawError.message === 'string' ? { message: rawError.message } : {}),
        }
      : undefined;
    const hostResult: HostCallResultMessage = {
      id: msg.id,
      ok: Boolean(msg.ok),
      result: msg.result,
      ...(error ? { error } : {}),
    };
    bridge.handleHostResult(hostResult);
    return;
  }
  if (
    msg.kind === 'stream.open' &&
    typeof msg.streamId === 'string' &&
    typeof msg.method === 'string'
  ) {
    void handleStreamOpen(msg.streamId, msg.method, msg.params);
    return;
  }
  if (msg.kind === 'stream.ack' && typeof msg.streamId === 'string') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.ackedBytes += Number(msg.bytes) || 0;
      if (state.resume && state.sentBytes - state.ackedBytes < 262144) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
    }
    return;
  }
  if (msg.kind === 'stream.cancel' && typeof msg.streamId === 'string') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.cancelled = true;
      if (state.resume) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
      activeStreams.delete(msg.streamId);
    }
    return;
  }
  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: {
          code: 'WORKER_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
});
