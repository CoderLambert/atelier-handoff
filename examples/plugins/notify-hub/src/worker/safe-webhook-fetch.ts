/**
 * @file Notify Hub 安全出站 Webhook HTTP 投递模块（Pinned DNS + 逐跳重定向 SSRF 校验）。
 * @implementation 使用 Node 原生 http/https.request 配合单次 DNS 解析校验（拦截云元数据与链路本地 IP）和手动逐跳重定向检查，消除原生 fetch 的 302 跳转绕过与 DNS 重绑定 TOCTOU 风险。
 * @updated 2026-12-26T04:08:00-06:00
 */
import type dns from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isBlockedIpAddress, validateRequestUrlSafety } from '@atelier/plugin-sdk/worker';

export type WebhookDnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export interface SafeWebhookPostOptions {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  maxRedirects?: number;
  dnsLookup?: WebhookDnsLookupFn;
}

export interface SafeWebhookResponse {
  ok: boolean;
  status: number;
  statusText: string;
  bodyText: string;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_RESPONSE_BODY_BYTES = 8 * 1024;

function buildPinnedLookup(customDnsLookup?: WebhookDnsLookupFn): typeof dns.lookup {
  return ((hostname: string, options: unknown, callback?: (...args: unknown[]) => void) => {
    const cb = typeof options === 'function' ? (options as (...args: unknown[]) => void) : callback;
    const opts =
      typeof options === 'object' && options !== null
        ? (options as dns.LookupOptions)
        : typeof options === 'number'
          ? { family: options }
          : {};
    if (!cb) return;

    const lookupImpl: WebhookDnsLookupFn =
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
      .catch((err: unknown) => {
        cb(err instanceof Error ? err : new Error(String(err)));
      });
  }) as typeof dns.lookup;
}

function sendSingleHop(params: {
  parsed: URL;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  bodyBuf: Buffer | undefined;
  signal: AbortSignal;
  lookup: typeof dns.lookup;
}): Promise<{
  status: number;
  statusText: string;
  location: string | null;
  bodyText: string;
}> {
  const { parsed, method, headers, bodyBuf, signal, lookup } = params;
  const transport = parsed.protocol === 'https:' ? https : http;
  const reqHeaders: Record<string, string> = { ...headers };
  if (
    bodyBuf !== undefined &&
    !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')
  ) {
    reqHeaders['Content-Length'] = String(bodyBuf.byteLength);
  }

  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      const reason = signal.reason;
      if (reason instanceof Error) {
        reject(reason);
      } else {
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        reject(abortErr);
      }
      return;
    }

    let settled = false;
    const req = transport.request(
      parsed,
      {
        method,
        headers: reqHeaders,
        lookup,
        agent: false,
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 200;
        const statusText = res.statusMessage ?? '';
        const rawLocation = res.headers.location;
        const location = Array.isArray(rawLocation)
          ? (rawLocation[0] ?? null)
          : typeof rawLocation === 'string'
            ? rawLocation
            : null;

        if (REDIRECT_STATUSES.has(status) && location) {
          res.resume();
          if (!settled) {
            settled = true;
            resolve({ status, statusText, location, bodyText: '' });
          }
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          if (totalBytes < MAX_RESPONSE_BODY_BYTES) {
            const remaining = MAX_RESPONSE_BODY_BYTES - totalBytes;
            chunks.push(buf.byteLength > remaining ? buf.subarray(0, remaining) : buf);
            totalBytes += Math.min(buf.byteLength, remaining);
          }
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            status,
            statusText,
            location: null,
            bodyText: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', (err) => {
          if (settled) return;
          settled = true;
          reject(err);
        });
      },
    );

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });

    if (bodyBuf !== undefined && bodyBuf.byteLength > 0) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

function stripCrossOriginSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (lower === 'authorization' || lower === 'cookie' || lower === 'proxy-authorization') {
      continue;
    }
    next[k] = v;
  }
  return next;
}

export async function safeWebhookPost(
  options: SafeWebhookPostOptions,
): Promise<SafeWebhookResponse> {
  const maxRedirects = options.maxRedirects ?? 3;
  const signal = AbortSignal.timeout(options.timeoutMs);
  const lookup = buildPinnedLookup(options.dnsLookup);

  let currentUrl = options.url;
  let method: 'POST' | 'GET' = 'POST';
  let headers: Record<string, string> = { ...options.headers };
  let bodyBuf: Buffer | undefined = Buffer.from(options.body, 'utf8');

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const safety = validateRequestUrlSafety(currentUrl, {
      blockCloudMetadata: true,
      allowedProtocols: ['https:', 'http:'],
    });
    if (!safety.allowed || !safety.parsed) {
      const err = new Error(
        safety.reason || `Blocked SSRF target "${currentUrl}".`,
      ) as NodeJS.ErrnoException;
      err.code = 'ERR_SSRF_BLOCKED';
      throw err;
    }

    const res = await sendSingleHop({
      parsed: safety.parsed,
      method,
      headers,
      bodyBuf,
      signal,
      lookup,
    });

    if (REDIRECT_STATUSES.has(res.status) && res.location) {
      if (hop >= maxRedirects) {
        throw new Error(`Too many redirects (exceeded ${maxRedirects}).`);
      }
      let nextParsed: URL;
      try {
        nextParsed = new URL(res.location, safety.parsed);
      } catch {
        throw new Error(`Invalid redirect location: ${res.location}`);
      }
      if (nextParsed.origin !== safety.parsed.origin) {
        headers = stripCrossOriginSensitiveHeaders(headers);
      }
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        method = 'GET';
        bodyBuf = undefined;
        const cleaned: Record<string, string> = {};
        for (const [k, v] of Object.entries(headers)) {
          const lower = k.toLowerCase();
          if (lower === 'content-type' || lower === 'content-length') continue;
          cleaned[k] = v;
        }
        headers = cleaned;
      }
      currentUrl = nextParsed.toString();
      continue;
    }

    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      statusText: res.statusText,
      bodyText: res.bodyText,
    };
  }

  throw new Error(`Too many redirects (exceeded ${maxRedirects}).`);
}
