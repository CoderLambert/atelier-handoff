/**
 * @file 提供带 Pinned DNS Lookup 的安全 HTTP/HTTPS 传输适配层，消除原生 fetch 二次 DNS 解析 TOCTOU。
 * @implementation 对标 sse-client.ts 的 buildSafeLookup 机制，基于 Node 原生 http/https.request 在连接建立期仅执行一次 DNS 解析并校验全部返回 IP（默认拦截云元数据/链路本地地址），将 IncomingMessage 封装为标准 Web Response 供 http-executor、oauth2-service 与 apifox-sync 复用。
 * @updated 2026-12-26T00:35:00-06:00
 */
import type dns from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { isBlockedIpAddress, isIpLiteralHost } from '../shared/ssrf.js';

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

export function isSsrfBlockedError(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && (err as NodeJS.ErrnoException).code === 'ERR_SSRF_BLOCKED';
}

export async function checkResolvedDnsSafety(
  parsed: URL,
  dnsLookup?: DnsLookupFn,
  failClosedOnDnsError = false,
): Promise<{ allowed: boolean; reason?: string }> {
  if (!dnsLookup) return { allowed: true };
  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname || hostname === 'localhost' || isIpLiteralHost(hostname)) {
    return { allowed: true };
  }
  try {
    const records = await dnsLookup(hostname, { all: true });
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          allowed: false,
          reason: `Blocked SSRF target "${parsed.hostname}" (resolved to restricted IP ${rec.address}).`,
        };
      }
    }
  } catch {
    if (failClosedOnDnsError) {
      return {
        allowed: false,
        reason: `Blocked SSRF check: DNS resolution failed for "${parsed.hostname}".`,
      };
    }
  }
  return { allowed: true };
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
      .catch((err: unknown) => {
        cb(err instanceof Error ? err : new Error(String(err)));
      });
  }) as typeof dns.lookup;
}

function normalizeInitHeaders(rawHeaders: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawHeaders) return out;
  if (rawHeaders instanceof Headers) {
    rawHeaders.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(rawHeaders)) {
    for (const pair of rawHeaders) {
      const k = pair[0];
      const v = pair[1];
      if (typeof k === 'string' && typeof v === 'string') {
        out[k] = v;
      }
    }
    return out;
  }
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (typeof v === 'string') {
      out[k] = v;
    }
  }
  return out;
}

async function serializeBodyForNodeRequest(
  body: BodyInit | null | undefined,
  headers: Record<string, string>,
): Promise<Buffer | undefined> {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') {
    return Buffer.from(body, 'utf8');
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (body instanceof ArrayBuffer) {
    return Buffer.from(body);
  }
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (body instanceof URLSearchParams) {
    return Buffer.from(body.toString(), 'utf8');
  }
  // FormData / Blob / ReadableStream fallback via standard Web Response serializer
  const temp = new Response(body);
  const generatedContentType = temp.headers.get('content-type');
  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
  if (generatedContentType && !hasContentType) {
    headers['Content-Type'] = generatedContentType;
  }
  const ab = await temp.arrayBuffer();
  return Buffer.from(ab);
}

function toWebResponse(res: http.IncomingMessage): Response {
  const status = res.statusCode ?? 200;
  const statusText = res.statusMessage ?? '';
  const headers = new Headers();
  for (const [key, val] of Object.entries(res.headers)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, val);
    }
  }

  if (NULL_BODY_STATUSES.has(status)) {
    res.resume();
    return new Response(null, { status, statusText, headers });
  }

  const webStream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
  return new Response(webStream, { status, statusText, headers });
}

export async function pinnedFetch(
  rawUrl: string,
  init: RequestInit,
  options: { blockCloudMetadata: boolean; dnsLookup?: DnsLookupFn },
): Promise<Response> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}" in pinnedFetch.`);
  }
  const isHttps = parsed.protocol === 'https:';
  const transport = isHttps ? https : http;
  const headers = normalizeInitHeaders(init.headers);
  const bodyBuf = await serializeBodyForNodeRequest(init.body, headers);
  if (
    bodyBuf !== undefined &&
    !Object.keys(headers).some((k) => k.toLowerCase() === 'content-length')
  ) {
    headers['Content-Length'] = String(bodyBuf.byteLength);
  }

  const safeLookup = buildSafeLookup(options.blockCloudMetadata, options.dnsLookup);

  return await new Promise<Response>((resolve, reject) => {
    const signal = init.signal ?? undefined;
    if (signal?.aborted) {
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
        method: init.method ?? 'GET',
        headers,
        lookup: safeLookup,
        agent: false,
        signal,
      },
      (res) => {
        if (settled) {
          res.destroy();
          return;
        }
        settled = true;
        resolve(toWebResponse(res));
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

export interface SafeTransportOptions {
  /**
   * @internal Test-only mock fetch override. Production callers must omit this
   * so requests always execute through DNS-pinned `pinnedFetch` (preventing
   * DNS-rebinding TOCTOU).
   */
  fetchImpl?: typeof fetch;
  blockCloudMetadata: boolean;
  dnsLookup?: DnsLookupFn;
}

export function createSafeTransport(
  options: SafeTransportOptions,
): (url: string, init: RequestInit) => Promise<Response> {
  const { fetchImpl, blockCloudMetadata, dnsLookup } = options;
  const useCustomFetch = typeof fetchImpl === 'function' && fetchImpl !== fetch;

  if (!useCustomFetch) {
    return (url, init) =>
      pinnedFetch(url, init, {
        blockCloudMetadata,
        dnsLookup,
      });
  }

  return async (url, init) => {
    if (blockCloudMetadata && dnsLookup) {
      const parsed = new URL(url);
      const dnsCheck = await checkResolvedDnsSafety(parsed, dnsLookup, true);
      if (!dnsCheck.allowed) {
        const err = new Error(
          dnsCheck.reason || `Blocked SSRF DNS target "${parsed.hostname}".`,
        ) as NodeJS.ErrnoException;
        err.code = 'ERR_SSRF_BLOCKED';
        throw err;
      }
    }
    return await fetchImpl(url, init);
  };
}
