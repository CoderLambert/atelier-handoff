/**
 * @file 提供 SSE 流式客户端的契约类型、SSRF 安全 DNS 查找、URL Secret 提取与环境变量解析。
 * @implementation 封装连接超时与流字节上限常量、初始会话状态、防 DNS Rebinding 的 custom lookup 及字符串截断累加器。
 * @updated 2026-12-26T19:45:00-08:00
 */
import type dns from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import type http from 'node:http';
import { isSensitiveQueryKey } from '../../shared/redaction.js';
import { isBlockedIpAddress } from '../../shared/ssrf.js';
import type {
  ApiEnvironment,
  AuthConfig,
  BodyConfig,
  HttpMethod,
  KeyValueRow,
  SseSessionState,
} from '../../shared/types.js';
import type { DnsLookupFn } from '../safe-http.js';
import type { SecretResolver } from '../http/response-codec.js';

export const SSE_CONNECT_TIMEOUT_MS = 12_000;
export const SSE_MAX_REDIRECTS = 5;
export const SSE_MAX_TOTAL_BYTES = 20 * 1024 * 1024; // 20 MiB hard stream cap

export interface SseConnectOptions {
  method?: HttpMethod;
  url: string;
  params?: readonly KeyValueRow[];
  headers?: readonly KeyValueRow[];
  auth?: AuthConfig;
  body?: BodyConfig;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  blockCloudMetadata?: boolean;
  dnsLookup?: DnsLookupFn;
}

export interface SseClientManager {
  getState(): SseSessionState;
  connect(options: SseConnectOptions): Promise<SseSessionState>;
  stop(): SseSessionState;
  clear(): SseSessionState;
  dispose(): void;
}

export function createInitialSseState(): SseSessionState {
  return {
    status: 'idle',
    method: 'GET',
    url: '',
    redactedUrl: '',
    totalBytes: 0,
    eventCount: 0,
    droppedEvents: 0,
    aggregatedText: '',
    aggregatedReasoning: '',
    events: [],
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

export function collectUrlSecrets(rawUrl: string, out: string[]): void {
  try {
    const u = new URL(rawUrl);
    if (u.password && !/^\{\{[^}]+\}\}$/u.test(u.password.trim())) {
      out.push(u.password);
    }
    for (const [k, v] of u.searchParams.entries()) {
      const trimmed = v.trim();
      if (isSensitiveQueryKey(k) && trimmed.length >= 4 && !/^\{\{[^}]+\}\}$/u.test(trimmed)) {
        out.push(trimmed);
      }
    }
    if (u.hash && u.hash.length > 1) {
      const frag = u.hash.slice(1);
      if (frag.includes('=')) {
        const fp = new URLSearchParams(frag);
        for (const [k, v] of fp.entries()) {
          const trimmed = v.trim();
          if (isSensitiveQueryKey(k) && trimmed.length >= 4 && !/^\{\{[^}]+\}\}$/u.test(trimmed)) {
            out.push(trimmed);
          }
        }
      }
    }
  } catch {
    // Ignore malformed URL here; validateRequestUrlSafety will reject it cleanly
  }
}

export function flattenResponseHeaders(raw: http.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
}

export function appendCapped(
  current: string,
  delta: string,
  maxChars: number,
): { value: string; truncated: boolean } {
  if (!delta) return { value: current, truncated: false };
  if (current.length >= maxChars) return { value: current, truncated: true };
  const remaining = maxChars - current.length;
  if (delta.length > remaining) {
    return { value: current + delta.slice(0, remaining), truncated: true };
  }
  return { value: current + delta, truncated: false };
}

export async function resolveSseEnvVars(
  env: ApiEnvironment | null,
  secrets: SecretResolver,
): Promise<{ vars: Record<string, string>; secretValues: string[] }> {
  const vars: Record<string, string> = {};
  const secretValues: string[] = [];
  if (!env) return { vars, secretValues };

  const hasExplicitBaseUrlRow = env.variables.some((v) => v.enabled && v.key.trim() === 'baseUrl');
  if (env.baseUrl?.trim() && !hasExplicitBaseUrlRow) {
    vars.baseUrl = env.baseUrl.trim();
  }

  for (const v of env.variables) {
    if (!v.enabled) continue;
    const key = v.key.trim();
    if (!key) continue;
    if (v.secret) {
      const stored = await secrets.getEnvSecret(env.id, key);
      const val = stored ?? v.value;
      vars[key] = val;
      if (val) secretValues.push(val);
    } else {
      vars[key] = v.value;
    }
  }
  return { vars, secretValues };
}
