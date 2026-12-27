/**
 * @file 提供 API Studio 后端 Worker 的 WebSocket 实时调试客户端会话管理器。
 * @implementation 基于 ws 库实现带自定义握手头与子协议的 ws/wss 连接，集成环境变量与加密 Secret 模板替换、SSRF 云元数据与 DNS Rebinding（连接期 custom lookup）双重拦截、定时心跳（Ping/Pong RTT 与自定义 Payload）、指数退避自动重连、帧体积与历史条数上限保护以及全链路敏感信息脱敏。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { randomUUID } from 'node:crypto';
import WebSocket, { type RawData } from 'ws';
import { redactSecretsInString } from '../shared/redaction.js';
import { resolveTemplateString } from '../shared/template.js';
import {
  MAX_WS_FRAME_CHARS,
  MAX_WS_MESSAGES,
  type WsEventPayload,
  type WsFrameRecord,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
  type WsSessionState,
} from '../shared/types.js';
import {
  WS_HANDSHAKE_TIMEOUT_MS,
  WS_MAX_PAYLOAD_BYTES,
  buildSafeLookup,
  normalizeHeartbeatConfig,
  normalizeReconnectConfig,
  rawDataToText,
  resolveWsEnvVars,
  type WsClientManager,
  type WsConnectOptions,
  type WsSendResult,
} from './ws/config.js';
import { createWsHeartbeatController } from './ws/heartbeat.js';
import { runWsConnectPreflight } from './ws/preflight.js';

export type { WsClientManager, WsConnectOptions, WsSendResult };

export function createWsClientManager(onEvent: (event: WsEventPayload) => void): WsClientManager {
  let socket: WebSocket | null = null;
  let connSeq = 0;
  let activeSecrets: string[] = [];
  let disposed = false;
  let manualDisconnect = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  let state: WsSessionState = {
    status: 'disconnected',
    url: '',
    redactedUrl: '',
    messages: [],
  };

  function snapshot(): WsSessionState {
    return {
      ...state,
      ...(state.heartbeat ? { heartbeat: { ...state.heartbeat } } : {}),
      ...(state.reconnect ? { reconnect: { ...state.reconnect } } : {}),
      messages: [...state.messages],
    };
  }

  function emitState(): void {
    if (disposed) return;
    onEvent({ type: 'state', state: snapshot() });
  }

  function cancelReconnectTimer(): void {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function pushFrame(
    direction: WsFrameRecord['direction'],
    rawText: string,
    sizeBytes?: number,
    truncated?: boolean,
  ): WsFrameRecord {
    const safePayload = redactSecretsInString(rawText, activeSecrets);
    const frame: WsFrameRecord = {
      id: `wsf-${randomUUID().slice(0, 8)}`,
      direction,
      payload: safePayload,
      sizeBytes: sizeBytes ?? Buffer.byteLength(rawText, 'utf8'),
      ...(truncated ? { truncated: true } : {}),
      timestamp: new Date().toISOString(),
    };
    state.messages = [...state.messages, frame].slice(-MAX_WS_MESSAGES);
    if (!disposed) {
      onEvent({ type: 'frame', frame });
    }
    return frame;
  }

  const heartbeatController = createWsHeartbeatController({
    isActive: (ws, mySeq) => mySeq === connSeq && !disposed && socket === ws,
    getState: () => state,
    setState: (next) => {
      state = next;
    },
    getActiveSecrets: () => activeSecrets,
    emitState,
    pushFrame,
  });

  function closeExistingSocket(code = 1000, reason = 'Client reconnecting'): void {
    if (!socket) return;
    const prev = socket;
    socket = null;
    try {
      if (prev.readyState === WebSocket.OPEN || prev.readyState === WebSocket.CONNECTING) {
        prev.close(code, reason);
      } else {
        prev.terminate();
      }
    } catch {
      try {
        prev.terminate();
      } catch {
        /* ignore cleanup errors */
      }
    }
  }

  async function openAttempt(
    options: WsConnectOptions,
    mySeq: number,
    attempt: number,
    heartbeat: WsHeartbeatConfig | undefined,
    reconnect: WsReconnectConfig | undefined,
  ): Promise<WsSessionState> {
    if (mySeq !== connSeq || disposed || manualDisconnect) {
      return snapshot();
    }

    const blockCloudMetadata = options.blockCloudMetadata !== false;
    const { varMap, secretValues } = await resolveWsEnvVars(options.environment, options.secrets);
    if (mySeq !== connSeq || disposed || manualDisconnect) {
      return snapshot();
    }
    const resolveStr = (input: string): string =>
      resolveTemplateString(input, { variables: varMap });

    const preflight = await runWsConnectPreflight({
      options,
      blockCloudMetadata,
      secretValues,
      heartbeat,
      resolveStr,
      isStale: () => mySeq !== connSeq || disposed || manualDisconnect,
    });
    activeSecrets = secretValues;
    if (preflight.status === 'stale') {
      return snapshot();
    }
    if (preflight.status === 'blocked') {
      state = {
        ...state,
        status: 'error',
        url: preflight.safeUrl,
        redactedUrl: preflight.safeUrl,
        protocol: undefined,
        connectedAt: undefined,
        heartbeat: preflight.safeHeartbeat,
        reconnect,
        nextReconnectAt: undefined,
        lastError: preflight.reason,
      };
      pushFrame('system', `Connection blocked: ${preflight.reason}`);
      emitState();
      return snapshot();
    }

    const { resolvedUrl, safeUrl, safeHeartbeat, headers, protocols } = preflight;

    state = {
      ...state,
      status: attempt > 0 ? 'reconnecting' : 'connecting',
      url: safeUrl,
      redactedUrl: safeUrl,
      protocol: undefined,
      connectedAt: undefined,
      heartbeat: safeHeartbeat,
      reconnect,
      reconnectAttempt: attempt,
      nextReconnectAt: undefined,
      lastError: undefined,
    };
    pushFrame(
      'system',
      attempt > 0
        ? `Reconnecting to ${safeUrl} (attempt ${attempt}/${reconnect?.maxAttempts ?? attempt})…`
        : `Connecting to ${safeUrl}…`,
    );
    emitState();

    return await new Promise<WsSessionState>((resolvePromise) => {
      let settled = false;
      let didOpen = false;
      let ssrfBlocked = false;
      const finish = (): void => {
        if (!settled) {
          settled = true;
          resolvePromise(snapshot());
        }
      };

      let ws: WebSocket;
      try {
        ws = new WebSocket(resolvedUrl, protocols.length > 0 ? protocols : undefined, {
          headers,
          handshakeTimeout: WS_HANDSHAKE_TIMEOUT_MS,
          maxPayload: WS_MAX_PAYLOAD_BYTES,
          lookup: buildSafeLookup(blockCloudMetadata, options.dnsLookup),
        });
      } catch (err) {
        const msg = redactSecretsInString(
          err instanceof Error ? err.message : String(err),
          secretValues,
        );
        state = {
          ...state,
          status: 'error',
          lastError: msg,
          nextReconnectAt: undefined,
        };
        pushFrame('system', `Connection failed: ${msg}`);
        emitState();
        finish();
        return;
      }

      socket = ws;

      ws.on('open', () => {
        if (mySeq !== connSeq || disposed || manualDisconnect) {
          ws.close(1000, 'Stale connection');
          finish();
          return;
        }
        didOpen = true;
        state = {
          ...state,
          status: 'connected',
          protocol: ws.protocol || undefined,
          connectedAt: new Date().toISOString(),
          reconnectAttempt: 0,
          nextReconnectAt: undefined,
          lastError: undefined,
        };
        pushFrame(
          'system',
          `Connected to ${safeUrl}${ws.protocol ? ` (subprotocol: ${ws.protocol})` : ''}`,
        );
        heartbeatController.start(ws, mySeq, heartbeat, resolveStr);
        emitState();
        finish();
      });

      ws.on('message', (data: RawData) => {
        if (mySeq !== connSeq || disposed) return;
        const { text, sizeBytes, truncated } = rawDataToText(data);
        pushFrame('received', text, sizeBytes, truncated);
      });

      ws.on('error', (err: Error) => {
        if (mySeq !== connSeq || disposed) {
          finish();
          return;
        }
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ERR_SSRF_BLOCKED' || /Blocked SSRF target/iu.test(err.message || '')) {
          ssrfBlocked = true;
        }
        const msg = redactSecretsInString(err.message || 'WebSocket error', secretValues);
        state = {
          ...state,
          status: 'error',
          lastError: msg,
        };
        pushFrame('system', `Error: ${msg}`);
        emitState();
        // Wait for the subsequent 'close' event to settle connect() when auto-reconnect may transition to 'reconnecting'
        if (didOpen || !reconnect?.enabled || ssrfBlocked) {
          finish();
        }
      });

      ws.on('close', (code: number, reasonBuf: Buffer) => {
        if (mySeq !== connSeq || disposed) {
          finish();
          return;
        }
        heartbeatController.stop();
        if (socket === ws) {
          socket = null;
        }
        const reason = redactSecretsInString(reasonBuf?.toString('utf8') ?? '', secretValues);
        const wasError = state.status === 'error';
        const baseAttempt = didOpen ? 0 : attempt;
        const canReconnect =
          !manualDisconnect &&
          !ssrfBlocked &&
          Boolean(reconnect?.enabled) &&
          baseAttempt < (reconnect?.maxAttempts ?? 0);

        if (canReconnect && reconnect) {
          const nextAttempt = baseAttempt + 1;
          const delayMs = Math.min(
            reconnect.maxDelayMs,
            Math.round(reconnect.initialDelayMs * Math.pow(2, baseAttempt)),
          );
          const nextReconnectAt = new Date(Date.now() + delayMs).toISOString();
          state = {
            ...state,
            status: 'reconnecting',
            connectedAt: undefined,
            reconnectAttempt: nextAttempt,
            nextReconnectAt,
          };
          pushFrame(
            'system',
            `Disconnected (code ${code}${reason ? `: ${reason}` : ''}) — reconnecting in ${delayMs}ms (attempt ${nextAttempt}/${reconnect.maxAttempts})`,
          );
          emitState();
          finish();

          cancelReconnectTimer();
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (mySeq !== connSeq || disposed || manualDisconnect) return;
            void openAttempt(options, mySeq, nextAttempt, heartbeat, reconnect);
          }, delayMs);
          return;
        }

        state = {
          ...state,
          status: wasError ? 'error' : 'disconnected',
          connectedAt: undefined,
          nextReconnectAt: undefined,
        };
        const exhaustedNote =
          !manualDisconnect &&
          !ssrfBlocked &&
          reconnect?.enabled &&
          baseAttempt >= reconnect.maxAttempts
            ? ` (max reconnect attempts ${reconnect.maxAttempts} reached)`
            : '';
        pushFrame(
          'system',
          `Disconnected (code ${code}${reason ? `: ${reason}` : ''})${exhaustedNote}`,
        );
        emitState();
        finish();
      });
    });
  }

  async function connect(options: WsConnectOptions): Promise<WsSessionState> {
    const mySeq = ++connSeq;
    manualDisconnect = false;
    cancelReconnectTimer();
    heartbeatController.stop();
    closeExistingSocket(1000, 'Switching WebSocket connection');

    const heartbeat = normalizeHeartbeatConfig(options.heartbeat);
    const reconnect = normalizeReconnectConfig(options.reconnect);

    state = {
      ...state,
      heartbeat,
      reconnect,
      reconnectAttempt: 0,
      nextReconnectAt: undefined,
      pingsSent: 0,
      pongsReceived: 0,
      lastRttMs: undefined,
    };

    return await openAttempt(options, mySeq, 0, heartbeat, reconnect);
  }

  function send(payload: string): WsSendResult {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return { ok: false, error: 'WebSocket is not connected.' };
    }
    const byteLen = Buffer.byteLength(payload, 'utf8');
    if (byteLen > WS_MAX_PAYLOAD_BYTES) {
      return {
        ok: false,
        error: `Payload exceeds maximum size (${WS_MAX_PAYLOAD_BYTES} bytes).`,
      };
    }
    try {
      socket.send(payload);
      const truncated = payload.length > MAX_WS_FRAME_CHARS;
      const storedText = truncated
        ? `${payload.slice(0, MAX_WS_FRAME_CHARS)}\n… [truncated ${byteLen} bytes]`
        : payload;
      const frame = pushFrame('sent', storedText, byteLen, truncated);
      return { ok: true, frame };
    } catch (err) {
      const msg = redactSecretsInString(
        err instanceof Error ? err.message : String(err),
        activeSecrets,
      );
      return { ok: false, error: msg };
    }
  }

  function disconnect(code = 1000, reason = 'Client closed'): WsSessionState {
    manualDisconnect = true;
    connSeq += 1;
    const wasReconnecting = state.status === 'reconnecting' || Boolean(reconnectTimer);
    cancelReconnectTimer();
    heartbeatController.stop();
    const hadSocket = Boolean(socket);
    closeExistingSocket(code, reason);
    state = {
      ...state,
      status: 'disconnected',
      connectedAt: undefined,
      reconnectAttempt: 0,
      nextReconnectAt: undefined,
      lastError: undefined,
    };
    if (hadSocket) {
      pushFrame('system', `Disconnected by client (code ${code})`);
    } else if (wasReconnecting) {
      pushFrame('system', 'Auto-reconnect cancelled by client');
    }
    emitState();
    return snapshot();
  }

  function clear(): WsSessionState {
    state = {
      ...state,
      messages: [],
    };
    emitState();
    return snapshot();
  }

  function dispose(): void {
    disposed = true;
    manualDisconnect = true;
    connSeq += 1;
    cancelReconnectTimer();
    heartbeatController.stop();
    closeExistingSocket(1000, 'Worker shutting down');
  }

  return {
    getState: snapshot,
    connect,
    send,
    disconnect,
    clear,
    dispose,
  };
}
