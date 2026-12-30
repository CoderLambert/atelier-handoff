/**
 * @file 提供 WebSocket 客户端的契约类型、配置归一化、DNS 安全查找与帧解码工具。
 * @implementation 封装握手超时、最大载荷、心跳与重连阈值常量、SSRF 防 DNS Rebinding custom lookup 及环境变量 Secret 解析。
 * @updated 2026-12-27T05:25:00-06:00
 */
import type dns from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import type { RawData } from 'ws';
import { isBlockedIpAddress } from '../../shared/ssrf.js';
import {
  MAX_WS_FRAME_CHARS,
  type ApiEnvironment,
  type KeyValueRow,
  type WsFrameRecord,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
  type WsSessionState,
} from '../../shared/types.js';
import type { DnsLookupFn, SecretResolver } from '../http-executor.js';

export const WS_HANDSHAKE_TIMEOUT_MS = 8_000;
export const WS_MAX_PAYLOAD_BYTES = 1024 * 1024; // 1 MiB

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

export function normalizeHeartbeatConfig(
  raw?: Partial<WsHeartbeatConfig>,
): WsHeartbeatConfig | undefined {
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

export function normalizeReconnectConfig(
  raw?: Partial<WsReconnectConfig>,
): WsReconnectConfig | undefined {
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

export function rawDataToText(data: RawData): {
  text: string;
  sizeBytes: number;
  truncated: boolean;
} {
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

export function buildSafeLookup(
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
          const first = filtered[0];
          if (!first) {
            const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
            err.code = 'ENOTFOUND';
            cb(err);
            return;
          }
          cb(null, first.address, first.family);
        }
      })
      .catch((err) => {
        cb(err);
      });
  }) as typeof dns.lookup;
}

export async function resolveWsEnvVars(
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
