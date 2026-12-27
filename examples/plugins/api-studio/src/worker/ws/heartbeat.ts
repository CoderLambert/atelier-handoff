/**
 * @file 提供 WebSocket 定时心跳控制器（Ping/Pong RTT 追踪与自定义 Payload 心跳）。
 * @implementation 维护心跳定时器与待响应 Ping 时间戳，并在发送自定义 Payload 前执行载荷体积限制与 Secret 脱敏记录。
 * @updated 2026-12-27T05:25:00-06:00
 */
import WebSocket from 'ws';
import { redactWsPayloadText } from '../../shared/exporters.js';
import {
  MAX_WS_FRAME_CHARS,
  type WsFrameRecord,
  type WsHeartbeatConfig,
  type WsSessionState,
} from '../../shared/types.js';
import { WS_MAX_PAYLOAD_BYTES } from './config.js';

export interface WsHeartbeatControllerDeps {
  isActive: (ws: WebSocket, mySeq: number) => boolean;
  getState: () => WsSessionState;
  setState: (next: WsSessionState) => void;
  getActiveSecrets: () => string[];
  emitState: () => void;
  pushFrame: (
    direction: WsFrameRecord['direction'],
    rawText: string,
    sizeBytes?: number,
    truncated?: boolean,
  ) => WsFrameRecord;
}

export interface WsHeartbeatController {
  start(
    ws: WebSocket,
    mySeq: number,
    config: WsHeartbeatConfig | undefined,
    resolveStr: (input: string) => string,
  ): void;
  stop(): void;
}

export function createWsHeartbeatController(
  deps: WsHeartbeatControllerDeps,
): WsHeartbeatController {
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let pendingPingSentAt: number | null = null;
  let activePongSocket: WebSocket | null = null;
  let activePongHandler: (() => void) | null = null;

  function stop(): void {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (activePongSocket && activePongHandler) {
      activePongSocket.off('pong', activePongHandler);
    }
    activePongSocket = null;
    activePongHandler = null;
    pendingPingSentAt = null;
  }

  function start(
    ws: WebSocket,
    mySeq: number,
    config: WsHeartbeatConfig | undefined,
    resolveStr: (input: string) => string,
  ): void {
    stop();
    if (!config?.enabled) return;

    if (config.mode === 'ping') {
      const onPong = () => {
        if (!deps.isActive(ws, mySeq)) return;
        const rtt =
          pendingPingSentAt !== null ? Math.max(0, Date.now() - pendingPingSentAt) : undefined;
        pendingPingSentAt = null;
        const cur = deps.getState();
        deps.setState({
          ...cur,
          pongsReceived: (cur.pongsReceived ?? 0) + 1,
          ...(rtt !== undefined ? { lastRttMs: rtt } : {}),
        });
        deps.emitState();
      };
      activePongSocket = ws;
      activePongHandler = onPong;
      ws.on('pong', onPong);
    }

    heartbeatTimer = setInterval(() => {
      if (!deps.isActive(ws, mySeq) || ws.readyState !== WebSocket.OPEN) {
        stop();
        return;
      }
      if (config.mode === 'ping') {
        try {
          pendingPingSentAt = Date.now();
          ws.ping();
          const cur = deps.getState();
          deps.setState({
            ...cur,
            pingsSent: (cur.pingsSent ?? 0) + 1,
          });
          deps.emitState();
        } catch {
          stop();
        }
        return;
      }

      const rawPayload = config.payload ?? '';
      const resolvedPayload = resolveStr(rawPayload);
      if (!resolvedPayload) return;
      const byteLen = Buffer.byteLength(resolvedPayload, 'utf8');
      if (byteLen > WS_MAX_PAYLOAD_BYTES) return;
      try {
        ws.send(resolvedPayload);
        const truncated = resolvedPayload.length > MAX_WS_FRAME_CHARS;
        const storedText = truncated
          ? `${resolvedPayload.slice(0, MAX_WS_FRAME_CHARS)}\n… [truncated ${byteLen} bytes]`
          : resolvedPayload;
        const scrubbedText = redactWsPayloadText(storedText, deps.getActiveSecrets());
        deps.pushFrame('sent', scrubbedText, byteLen, truncated);
        const cur = deps.getState();
        deps.setState({
          ...cur,
          pingsSent: (cur.pingsSent ?? 0) + 1,
        });
        deps.emitState();
      } catch {
        stop();
      }
    }, config.intervalMs);
  }

  return { start, stop };
}
