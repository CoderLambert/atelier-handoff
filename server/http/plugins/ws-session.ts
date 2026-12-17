/**
 * @file 管理单条已鉴权 Tier 2 插件 WebSocket 会话的消息分发、流控与生命周期清理。
 * @implementation 桥接 ExternalPluginWorkerHost 的 RPC 与 256 KiB Credit 流式通道，维护 pendingStreams 竞态保护与 ws.bufferedAmount 背压阈值，并在插件停用、总开关关闭或断连时确定性取消全部活跃流。
 * @updated 2026-12-17T23:50:00+08:00
 */
import { WebSocket, type RawData } from 'ws';
import { AppError } from '#shared/errors.js';
import {
  PLUGIN_STREAM_WINDOW_BYTES,
  PLUGIN_WS_MAX_FRAME_BYTES,
  pluginWsClientFrameSchema,
  type PluginWsServerFrame,
} from '#shared/plugins/index.js';
import type {
  ExternalPluginWorkerHost,
  PluginLifecycleService,
  PluginWorkerStreamHandle,
} from '#server/modules/plugins/index.js';

const WS_BUFFERED_HIGH_WATER_BYTES = PLUGIN_STREAM_WINDOW_BYTES * 2;
const WS_BUFFERED_HARD_CAP_BYTES = PLUGIN_STREAM_WINDOW_BYTES * 4;
const WS_ACK_DRAIN_POLL_MS = 25;

export interface PluginWsSessionTicket {
  readonly pluginId: string;
  readonly projectId: string | null;
}

function toBuffer(raw: RawData): Buffer {
  return Array.isArray(raw) ? Buffer.concat(raw) : Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
}

export function attachPluginWsSession(options: {
  ws: WebSocket;
  ticket: PluginWsSessionTicket;
  lifecycle: PluginLifecycleService;
  workerHost: ExternalPluginWorkerHost;
  heartbeatMs: number;
  heartbeatTimeoutMs: number;
  highWaterBytes?: number;
  hardCapBytes?: number;
}): void {
  const {
    ws,
    ticket,
    lifecycle,
    workerHost,
    heartbeatMs,
    heartbeatTimeoutMs,
    highWaterBytes = WS_BUFFERED_HIGH_WATER_BYTES,
    hardCapBytes = WS_BUFFERED_HARD_CAP_BYTES,
  } = options;

  const openStreams = new Map<string, PluginWorkerStreamHandle>();
  const pendingStreams = new Map<string, { cancelled: boolean }>();
  const deferredAcks = new Map<string, number>();
  let ackDrainTimer: ReturnType<typeof setTimeout> | undefined;
  let forceCloseTimer: ReturnType<typeof setTimeout> | undefined;
  let pongAt = Date.now();
  let incomingBytes = 0;
  let closed = false;

  const sendFrame = (frame: PluginWsServerFrame, droppable = false): void => {
    if (closed || ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount >= hardCapBytes) {
      cleanupConnection('PLUGIN_WS_BACKPRESSURE_OVERFLOW');
      return;
    }
    if (droppable && ws.bufferedAmount >= highWaterBytes) return;
    try {
      ws.send(JSON.stringify(frame));
    } catch {
      /* Ignore send errors during peer disconnect. */
    }
  };

  const flushDeferredAcks = (): void => {
    ackDrainTimer = undefined;
    if (closed || deferredAcks.size === 0) return;
    if (ws.bufferedAmount >= hardCapBytes) {
      cleanupConnection('PLUGIN_WS_BACKPRESSURE_OVERFLOW');
      return;
    }
    if (ws.bufferedAmount >= highWaterBytes) {
      ackDrainTimer = setTimeout(flushDeferredAcks, WS_ACK_DRAIN_POLL_MS);
      ackDrainTimer.unref?.();
      return;
    }
    for (const [streamId, bytes] of [...deferredAcks.entries()]) {
      deferredAcks.delete(streamId);
      openStreams.get(streamId)?.ack(bytes);
    }
  };

  const forwardStreamAck = (streamId: string, bytes: number): void => {
    if (bytes <= 0) return;
    if (ws.bufferedAmount >= highWaterBytes) {
      deferredAcks.set(streamId, (deferredAcks.get(streamId) ?? 0) + bytes);
      if (ackDrainTimer === undefined) {
        ackDrainTimer = setTimeout(flushDeferredAcks, WS_ACK_DRAIN_POLL_MS);
        ackDrainTimer.unref?.();
      }
      return;
    }
    openStreams.get(streamId)?.ack(bytes);
  };

  const cleanupConnection = (closeCode?: string) => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    if (ackDrainTimer !== undefined) {
      clearTimeout(ackDrainTimer);
      ackDrainTimer = undefined;
    }
    deferredAcks.clear();
    unregisterLifecycle();
    unregisterKillSwitch();
    unsubscribeWorkerEvents();
    for (const pending of pendingStreams.values()) pending.cancelled = true;
    pendingStreams.clear();
    for (const stream of openStreams.values()) stream.cancel();
    openStreams.clear();

    if (closeCode) {
      if (ws.readyState === WebSocket.OPEN) ws.close(1008, closeCode);
      forceCloseTimer ??= setTimeout(() => ws.terminate(), 500);
      forceCloseTimer.unref?.();
    }
  };

  const unregisterLifecycle = lifecycle.registerHooks(ticket.pluginId, {
    onDisabled: (ctx) => {
      if (ticket.projectId === null) {
        if (!ctx.projectId) cleanupConnection('PLUGIN_DISABLED');
        return;
      }
      if (ctx.shouldAffectProject(ticket.projectId)) cleanupConnection('PLUGIN_DISABLED');
    },
  });
  const unregisterKillSwitch = lifecycle.registerTrustedHostKillSwitch(() => {
    cleanupConnection('PLUGIN_TRUST_REVOKED');
  });
  const unsubscribeWorkerEvents = workerHost.subscribeWorkerEvents(
    ticket.pluginId,
    ticket.projectId,
    (ev) => sendFrame({ type: 'worker.event', event: ev.event, payload: ev.payload }, true),
  );

  const heartbeat = setInterval(() => {
    if (Date.now() - pongAt >= heartbeatTimeoutMs) {
      cleanupConnection('PLUGIN_WS_HEARTBEAT_TIMEOUT');
      return;
    }
    if (ws.readyState === WebSocket.OPEN) ws.ping();
  }, heartbeatMs);
  heartbeat.unref?.();

  ws.on('pong', () => {
    pongAt = Date.now();
  });
  ws.on('error', () => cleanupConnection());
  ws.once('close', () => {
    clearTimeout(forceCloseTimer);
    cleanupConnection();
  });

  sendFrame({
    type: 'ready',
    pluginId: ticket.pluginId,
    projectId: ticket.projectId,
    windowBytes: PLUGIN_STREAM_WINDOW_BYTES,
  });

  ws.on('message', (raw, isBinary) => {
    if (closed || isBinary) {
      cleanupConnection('PLUGIN_WS_PROTOCOL_ERROR');
      return;
    }
    const bytes = toBuffer(raw);
    incomingBytes += bytes.byteLength;
    if (incomingBytes > PLUGIN_WS_MAX_FRAME_BYTES * 2) {
      cleanupConnection('PLUGIN_WS_PROTOCOL_ERROR');
      return;
    }

    let parsed: ReturnType<typeof pluginWsClientFrameSchema.safeParse>;
    try {
      parsed = pluginWsClientFrameSchema.safeParse(JSON.parse(bytes.toString('utf8')));
    } catch {
      incomingBytes -= bytes.byteLength;
      cleanupConnection('PLUGIN_WS_PROTOCOL_ERROR');
      return;
    }
    if (!parsed.success) {
      incomingBytes -= bytes.byteLength;
      sendFrame({
        type: 'error',
        code: 'PLUGIN_WS_INVALID_FRAME',
        message: '插件 WebSocket 入站帧格式无效。',
      });
      return;
    }

    const frame = parsed.data;
    const releaseBytes = () => {
      incomingBytes = Math.max(0, incomingBytes - bytes.byteLength);
    };

    if (frame.type === 'ping') {
      releaseBytes();
      sendFrame({ type: 'pong', ts: frame.ts });
      return;
    }
    if (frame.type === 'stream.ack') {
      releaseBytes();
      forwardStreamAck(frame.streamId, frame.bytes);
      return;
    }
    if (frame.type === 'stream.cancel') {
      releaseBytes();
      deferredAcks.delete(frame.streamId);
      const pending = pendingStreams.get(frame.streamId);
      if (pending) pending.cancelled = true;
      const handle = openStreams.get(frame.streamId);
      openStreams.delete(frame.streamId);
      handle?.cancel();
      return;
    }
    if (frame.type === 'rpc.call') {
      void workerHost
        .call(ticket.pluginId, frame.method, frame.params, { projectId: ticket.projectId })
        .then((result) => sendFrame({ type: 'rpc.result', id: frame.id, ok: true, result }))
        .catch((error: unknown) => {
          sendFrame({
            type: 'rpc.result',
            id: frame.id,
            ok: false,
            error: {
              code: error instanceof AppError ? error.code : 'PLUGIN_WORKER_ERROR',
              message: error instanceof Error ? error.message : 'Worker 调用失败。',
            },
          });
        })
        .finally(releaseBytes);
      return;
    }
    if (frame.type === 'stream.open') {
      if (openStreams.has(frame.streamId) || pendingStreams.has(frame.streamId)) {
        releaseBytes();
        sendFrame({
          type: 'stream.error',
          streamId: frame.streamId,
          error: {
            code: 'PLUGIN_STREAM_DUPLICATE',
            message: `流标识符 "${frame.streamId}" 已在使用中。`,
          },
        });
        return;
      }

      const pendingEntry = { cancelled: false };
      pendingStreams.set(frame.streamId, pendingEntry);
      let openedSent = false;
      let endedOrFailed = false;
      const emitOpenedOnce = () => {
        if (openedSent || endedOrFailed || pendingEntry.cancelled || closed) return;
        openedSent = true;
        sendFrame({ type: 'stream.opened', streamId: frame.streamId });
      };

      void workerHost
        .openStream(
          ticket.pluginId,
          {
            streamId: frame.streamId,
            method: frame.method,
            params: frame.params,
            projectId: ticket.projectId,
          },
          {
            onOpened: emitOpenedOnce,
            onChunk: (data, chunkBytes) => {
              if (pendingEntry.cancelled || closed) return;
              emitOpenedOnce();
              sendFrame({
                type: 'stream.chunk',
                streamId: frame.streamId,
                data,
                bytes: chunkBytes,
              });
            },
            onEnd: (result) => {
              pendingStreams.delete(frame.streamId);
              deferredAcks.delete(frame.streamId);
              endedOrFailed = true;
              openStreams.delete(frame.streamId);
              if (pendingEntry.cancelled || closed) return;
              emitOpenedOnce();
              sendFrame({ type: 'stream.end', streamId: frame.streamId, result });
            },
            onError: (error) => {
              pendingStreams.delete(frame.streamId);
              deferredAcks.delete(frame.streamId);
              endedOrFailed = true;
              openStreams.delete(frame.streamId);
              if (pendingEntry.cancelled || closed) return;
              sendFrame({ type: 'stream.error', streamId: frame.streamId, error });
            },
          },
        )
        .then((handle) => {
          pendingStreams.delete(frame.streamId);
          if (closed || pendingEntry.cancelled) {
            handle.cancel();
            return;
          }
          if (!endedOrFailed) {
            openStreams.set(frame.streamId, handle);
            emitOpenedOnce();
          }
        })
        .catch((error: unknown) => {
          pendingStreams.delete(frame.streamId);
          deferredAcks.delete(frame.streamId);
          if (closed || pendingEntry.cancelled) return;
          sendFrame({
            type: 'stream.error',
            streamId: frame.streamId,
            error: {
              code: error instanceof AppError ? error.code : 'PLUGIN_STREAM_OPEN_FAILED',
              message: error instanceof Error ? error.message : '打开插件流失败。',
            },
          });
        })
        .finally(releaseBytes);
    }
  });
}
