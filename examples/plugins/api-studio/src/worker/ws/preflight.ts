/**
 * @file 提供 WebSocket 连接前的 URL、请求头脱敏收集与静态/DNS SSRF 安全预检。
 * @implementation 解析目标 URL 与子协议、收集敏感查询参数与请求头以供帧脱敏、执行静态 URL 与 pre-connect DNS 安全检查。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import { redactWsPayloadText } from '../../shared/exporters.js';
import {
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from '../../shared/redaction.js';
import {
  isBlockedIpAddress,
  isIpLiteralHost,
  validateWebSocketUrlSafety,
} from '../../shared/ssrf.js';
import type { WsHeartbeatConfig } from '../../shared/types.js';
import type { DnsLookupFn } from '../http-executor.js';
import type { WsConnectOptions } from './config.js';

export interface WsPreflightParams {
  options: WsConnectOptions;
  blockCloudMetadata: boolean;
  secretValues: string[];
  heartbeat: WsHeartbeatConfig | undefined;
  resolveStr: (input: string) => string;
  isStale: () => boolean;
}

export type WsPreflightResult =
  | { status: 'stale' }
  | {
      status: 'blocked';
      safeUrl: string;
      safeHeartbeat: WsHeartbeatConfig | undefined;
      reason: string;
    }
  | {
      status: 'ok';
      resolvedUrl: string;
      safeUrl: string;
      safeHeartbeat: WsHeartbeatConfig | undefined;
      headers: Record<string, string>;
      protocols: string[];
    };

export async function runWsConnectPreflight(params: WsPreflightParams): Promise<WsPreflightResult> {
  const { options, blockCloudMetadata, secretValues, heartbeat, resolveStr, isStale } = params;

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
    return { status: 'blocked', safeUrl, safeHeartbeat, reason };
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
      if (isStale()) {
        return { status: 'stale' };
      }
      for (const rec of records) {
        if (isBlockedIpAddress(rec.address)) {
          const reason = `Blocked SSRF target "${urlCheck.parsed.hostname}" (resolved to restricted IP ${rec.address}).`;
          return { status: 'blocked', safeUrl, safeHeartbeat, reason };
        }
      }
    } catch {
      /* Let WebSocket handshake surface DNS resolution errors naturally */
    }
  }

  if (isStale()) {
    return { status: 'stale' };
  }

  return { status: 'ok', resolvedUrl, safeUrl, safeHeartbeat, headers, protocols };
}
