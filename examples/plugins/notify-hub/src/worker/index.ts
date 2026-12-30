/**
 * @file examples/plugins/notify-hub/src/worker/index.ts
 * @implementation Notify Hub Worker IPC 入口：桥接宿主调用结果并分发 RPC 请求。
 * @updated 2026-12-26
 */

import { normalizeHostCallResult } from '@atelier/plugin-sdk/worker';
import { handleRpc } from './rpc';
import { bridge } from './types';

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

process.on('message', (rawMsg: unknown) => {
  void (async () => {
    if (!rawMsg || typeof rawMsg !== 'object') return;
    const msg = rawMsg as Record<string, unknown>;

    if (msg.kind === 'host-result') {
      const hostResult = normalizeHostCallResult(msg);
      if (hostResult) bridge.handleHostResult(hostResult);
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
  })();
});
