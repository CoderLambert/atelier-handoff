/**
 * @file 提供 API Studio 后端 Worker 的 WebSocket 实时调试客户端会话管理器。
 * @implementation 基于 ws 库实现带自定义握手头与子协议的 ws/wss 连接，集成环境变量与加密 Secret 模板替换、SSRF 云元数据与 DNS Rebinding（连接期 custom lookup）双重拦截、定时心跳（Ping/Pong RTT 与自定义 Payload）、指数退避自动重连、帧体积与历史条数上限保护以及全链路敏感信息脱敏。
 * @updated 2026-12-19T04:46:00-08:00
 */
import { randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import WebSocket, { type RawData } from 'ws';
import { redactWsPayloadText } from '../shared/exporters.js';
import {
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import { isBlockedIpAddress, isIpLiteralHost, validateWebSocketUrlSafety } from '../shared/ssrf.js';
import { resolveTemplateString } from '../shared/template.js';
import {
  MAX_WS_FRAME_CHARS,
  MAX_WS_MESSAGES,
  type ApiEnvironment,
  type KeyValueRow,
  type WsEventPayload,
  type WsFrameRecord,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
  type WsSessionState,
} from '../shared/types.js';
import type { DnsLookupFn, SecretResolver } from './http-executor.js';

const WS_HANDSHAKE_TIMEOUT_MS = 8_000;
const WS_MAX_PAYLOAD_BYTES = 1024 * 1024; // 1 MiB

const WS_HEARTBEAT_MIN_MS = 100;
const WS_HEARTBEAT_MAX_MS = 300_000;
const WS_HEARTBEAT_DEFAULT_MS = 30_000;

const WS_RECONNECT_MIN_ATTEMPTS = 1;
const WS_RECONNECT_MAX_ATTEMPTS = 20;
const WS_RECONNECT_DEFAULT_ATTEMPTS = 5;
const WS_RECONNECT_MIN_DELAY_MS = 50;
const WS_RECONNECT_MAX_DELAY_MS = 60_000;
const WS_RECONNECT_DEFAULT_INITIAL_MS = 1_000;
const WS_RECONNECT_DEFAULT_MAX_MS = 30_000;

export interface WsConnectOptions {
  url: string;
  headers?: readonly KeyValueRow[];
  protocols?: readonly string[];
  heartbeat?: Partial<WsHeartbeatConfig>;
  reconnect?: Partial<WsReconnectConfig>;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  blockCloudMetadata?: boolean;
  dnsLookup?: DnsLookupFn;
}

export interface WsSendResult {
  ok: boolean;
  frame?: WsFrameRecord;
  error?: string;
}

export interface WsClientManager {
  getState(): WsSessionState;
  connect(options: WsConnectOptions): Promise<WsSessionState>;
  send(payload: string): WsSendResult;
  disconnect(code?: number, reason?: string): WsSessionState;
  clear(): WsSessionState;
  dispose(): void;
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : fallback;
  return Math.min(Math.max(num, min), max);
}

function normalizeHeartbeatConfig(raw?: Partial<WsHeartbeatConfig>): WsHeartbeatConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const mode = raw.mode === 'payload' ? 'payload' : 'ping';
  const intervalMs = clampInt(
    raw.intervalMs,
    WS_HEARTBEAT_MIN_MS,
    WS_HEARTBEAT_MAX_MS,
    WS_HEARTBEAT_DEFAULT_MS,
  );
  const payload = typeof raw.payload === 'string' ? raw.payload : undefined;
  return {
    enabled: Boolean(raw.enabled),
    intervalMs,
    mode,
    ...(payload !== undefined ? { payload } : {}),
  };
}

function normalizeReconnectConfig(raw?: Partial<WsReconnectConfig>): WsReconnectConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const maxAttempts = clampInt(
    raw.maxAttempts,
    WS_RECONNECT_MIN_ATTEMPTS,
    WS_RECONNECT_MAX_ATTEMPTS,
    WS_RECONNECT_DEFAULT_ATTEMPTS,
  );
  const initialDelayMs = clampInt(
    raw.initialDelayMs,
    WS_RECONNECT_MIN_DELAY_MS,
    WS_RECONNECT_MAX_DELAY_MS,
    WS_RECONNECT_DEFAULT_INITIAL_MS,
  );
  const maxDelayMs = Math.max(
    initialDelayMs,
    clampInt(
      raw.maxDelayMs,
      WS_RECONNECT_MIN_DELAY_MS,
      WS_RECONNECT_MAX_DELAY_MS,
      WS_RECONNECT_DEFAULT_MAX_MS,
    ),
  );
  return {
    enabled: Boolean(raw.enabled),
    maxAttempts,
    initialDelayMs,
    maxDelayMs,
  };
}

function rawDataToText(data: RawData): { text: string; sizeBytes: number; truncated: boolean } {
  let buf: Buffer;
  if (Buffer.isBuffer(data)) {
    buf = data;
  } else if (Array.isArray(data)) {
    buf = Buffer.concat(data);
  } else if (data instanceof ArrayBuffer) {
    buf = Buffer.from(data);
  } else {
    buf = Buffer.from(String(data), 'utf8');
  }

  const sizeBytes = buf.byteLength;
  const fullText = buf.toString('utf8');
  if (fullText.length <= MAX_WS_FRAME_CHARS) {
    return { text: fullText, sizeBytes, truncated: false };
  }
  return {
    text: `${fullText.slice(0, MAX_WS_FRAME_CHARS)}\n… [truncated ${sizeBytes} bytes]`,
    sizeBytes,
    truncated: true,
  };
}

function buildSafeLookup(
  blockCloudMetadata: boolean,
  customDnsLookup?: DnsLookupFn,
): typeof dns.lookup {
  return ((hostname: string, options: unknown, callback?: (...args: unknown[]) => void) => {
    const cb = typeof options === 'function' ? (options as (...args: unknown[]) => void) : callback;
    const opts =
      typeof options === 'object' && options !== null
        ? (options as dns.LookupOptions)
        : typeof options === 'number'
          ? { family: options }
          : {};
    if (!cb) return;

    const lookupImpl: DnsLookupFn =
      customDnsLookup ??
      (async (host, o) => {
        const raw = await dnsLookupDefault(host, o);
        return Array.isArray(raw) ? raw : [raw];
      });
    void lookupImpl(hostname, { all: true })
      .then((records) => {
        if (!records || records.length === 0) {
          const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
          err.code = 'ENOTFOUND';
          cb(err);
          return;
        }
        if (blockCloudMetadata) {
          for (const rec of records) {
            if (isBlockedIpAddress(rec.address)) {
              const err = new Error(
                `Blocked SSRF target "${hostname}" (resolved to restricted IP ${rec.address}).`,
              ) as NodeJS.ErrnoException;
              err.code = 'ERR_SSRF_BLOCKED';
              cb(err);
              return;
            }
          }
        }
        const filtered =
          opts.family === 4 || opts.family === 6
            ? records.filter((r) => r.family === opts.family)
            : records;
        if (filtered.length === 0) {
          if (opts.all) {
            cb(null, []);
          } else {
            const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
            err.code = 'ENOTFOUND';
            cb(err);
          }
          return;
        }
        if (opts.all) {
          cb(null, filtered);
        } else {
          cb(null, filtered[0]!.address, filtered[0]!.family);
        }
      })
      .catch((err) => {
        cb(err);
      });
  }) as typeof dns.lookup;
}

export function createWsClientManager(onEvent: (event: WsEventPayload) => void): WsClientManager {
  let socket: WebSocket | null = null;
  let connSeq = 0;
  let activeSecrets: string[] = [];
  let disposed = false;
  let manualDisconnect = false;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let pendingPingSentAt: number | null = null;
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

  function stopHeartbeat(): void {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    pendingPingSentAt = null;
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

  async function resolveEnvVars(
    environment: ApiEnvironment | null,
    secrets: SecretResolver,
  ): Promise<{ varMap: Record<string, string>; secretValues: string[] }> {
    const varMap: Record<string, string> = {};
    const secretValues: string[] = [];
    if (!environment) return { varMap, secretValues };
    const hasExplicitBaseUrlRow = environment.variables.some((v) => v.key.trim() === 'baseUrl');
    if (environment.baseUrl && !hasExplicitBaseUrlRow) {
      varMap.baseUrl = environment.baseUrl;
    }
    for (const v of environment.variables) {
      const key = v.key.trim();
      if (!v.enabled || !key) continue;
      if (v.secret) {
        const secretVal = await secrets.getEnvSecret(environment.id, key);
        if (secretVal !== null && secretVal !== '') {
          varMap[key] = secretVal;
          secretValues.push(secretVal);
        } else if (v.value) {
          varMap[key] = v.value;
          secretValues.push(v.value);
        }
      } else {
        varMap[key] = v.value;
      }
    }
    return { varMap, secretValues };
  }

  function startHeartbeat(
    ws: WebSocket,
    mySeq: number,
    config: WsHeartbeatConfig | undefined,
    resolveStr: (input: string) => string,
  ): void {
    stopHeartbeat();
    if (!config?.enabled) return;

    if (config.mode === 'ping') {
      ws.on('pong', () => {
        if (mySeq !== connSeq || disposed || socket !== ws) return;
        const rtt =
          pendingPingSentAt !== null ? Math.max(0, Date.now() - pendingPingSentAt) : undefined;
        pendingPingSentAt = null;
        state = {
          ...state,
          pongsReceived: (state.pongsReceived ?? 0) + 1,
          ...(rtt !== undefined ? { lastRttMs: rtt } : {}),
        };
        emitState();
      });
    }

    heartbeatTimer = setInterval(() => {
      if (mySeq !== connSeq || disposed || socket !== ws || ws.readyState !== WebSocket.OPEN) {
        stopHeartbeat();
        return;
      }
      if (config.mode === 'ping') {
        try {
          pendingPingSentAt = Date.now();
          ws.ping();
          state = {
            ...state,
            pingsSent: (state.pingsSent ?? 0) + 1,
          };
          emitState();
        } catch {
          stopHeartbeat();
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
        const scrubbedText = redactWsPayloadText(storedText, activeSecrets);
        pushFrame('sent', scrubbedText, byteLen, truncated);
        state = {
          ...state,
          pingsSent: (state.pingsSent ?? 0) + 1,
        };
        emitState();
      } catch {
        stopHeartbeat();
      }
    }, config.intervalMs);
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
    const { varMap, secretValues } = await resolveEnvVars(options.environment, options.secrets);
    if (mySeq !== connSeq || disposed || manualDisconnect) {
      return snapshot();
    }
    const resolveStr = (input: string): string =>
      resolveTemplateString(input, { variables: varMap });

    const rawUrl = options.url.trim();
    const resolvedUrl = resolveStr(rawUrl);

    // Collect sensitive literal query/fragment values from resolved URL so echoed frames are scrubbed
    try {
      const parsedForSecrets = new URL(resolvedUrl);
      parsedForSecrets.searchParams.forEach((val, key) => {
        if (isSensitiveQueryKey(key) && val.trim() && !/^\{\{[^{}]+\}\}$/u.test(val.trim())) {
          secretValues.push(val.trim());
        }
      });
    } catch {
      /* invalid URL will be rejected by validateWebSocketUrlSafety below */
    }

    // Collect custom headers and any sensitive header values for redaction
    const headers: Record<string, string> = {};
    for (const row of options.headers ?? []) {
      if (!row.enabled || !row.key.trim()) continue;
      const k = row.key.trim();
      const v = resolveStr(row.value);
      headers[k] = v;
      if (isSensitiveHeaderName(k) && v.trim()) {
        secretValues.push(v.trim());
        const stripped = v
          .trim()
          .replace(/^(?:Bearer|Basic)\s+/iu, '')
          .trim();
        if (stripped && stripped !== v.trim()) {
          secretValues.push(stripped);
        }
      }
    }

    const protocols = (options.protocols ?? []).map((p) => resolveStr(p).trim()).filter(Boolean);

    activeSecrets = secretValues;
    const safeUrl = redactUrl(resolvedUrl || rawUrl, secretValues);
    const safeHeartbeat = heartbeat
      ? {
          ...heartbeat,
          ...(heartbeat.payload !== undefined
            ? { payload: redactWsPayloadText(heartbeat.payload, secretValues) }
            : {}),
        }
      : undefined;

    // 1. Protocol & static SSRF check (never auto-reconnect if blocked)
    const urlCheck = validateWebSocketUrlSafety(resolvedUrl, { blockCloudMetadata });
    if (!urlCheck.allowed || !urlCheck.parsed) {
      const reason = redactSecretsInString(
        urlCheck.reason || 'Invalid or blocked WebSocket URL.',
        secretValues,
      );
      state = {
        ...state,
        status: 'error',
        url: safeUrl,
        redactedUrl: safeUrl,
        protocol: undefined,
        connectedAt: undefined,
        heartbeat: safeHeartbeat,
        reconnect,
        nextReconnectAt: undefined,
        lastError: reason,
      };
      pushFrame('system', `Connection blocked: ${reason}`);
      emitState();
      return snapshot();
    }

    // 2. Pre-connect DNS safety check (re-run on every attempt; never auto-reconnect if blocked)
    const parsedHost = urlCheck.parsed.hostname.trim().toLowerCase();
    if (
      blockCloudMetadata &&
      parsedHost &&
      parsedHost !== 'localhost' &&
      !isIpLiteralHost(parsedHost)
    ) {
      const lookupImpl: DnsLookupFn =
        options.dnsLookup ??
        (async (host, o) => {
          const raw = await dnsLookupDefault(host, o);
          return Array.isArray(raw) ? raw : [raw];
        });
      try {
        const records = await lookupImpl(parsedHost, { all: true });
        if (mySeq !== connSeq || disposed || manualDisconnect) {
          return snapshot();
        }
        for (const rec of records) {
          if (isBlockedIpAddress(rec.address)) {
            const reason = `Blocked SSRF target "${urlCheck.parsed.hostname}" (resolved to restricted IP ${rec.address}).`;
            state = {
              ...state,
              status: 'error',
              url: safeUrl,
              redactedUrl: safeUrl,
              protocol: undefined,
              connectedAt: undefined,
              heartbeat: safeHeartbeat,
              reconnect,
              nextReconnectAt: undefined,
              lastError: reason,
            };
            pushFrame('system', `Connection blocked: ${reason}`);
            emitState();
            return snapshot();
          }
        }
      } catch {
        /* Let WebSocket handshake surface DNS resolution errors naturally */
      }
    }

    if (mySeq !== connSeq || disposed || manualDisconnect) {
      return snapshot();
    }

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
        startHeartbeat(ws, mySeq, heartbeat, resolveStr);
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
        stopHeartbeat();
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
    stopHeartbeat();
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
    stopHeartbeat();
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
    stopHeartbeat();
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
