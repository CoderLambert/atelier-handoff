/**
 * @file 提供扩展直装网络下载的 SSRF 逐跳重定向、官方白名单防降级与 DNS 绑定守卫。
 * @implementation 强制 redirect: manual（最多 5 跳）、相对 Location 归一化与跨源凭据头剥离；官方白名单通道严禁 302 跳出白名单；自定义源直连走 node:https 自定义 lookup 绑 IP（兼容 Node 24 options.all 数组回调、全量 IPv6 规范解析与显式 TLS SNI），配 HTTPS_PROXY 且未命中 NO_PROXY 时走代理 fetch 并维持全跳 HTTPS/私网校验与总超时截止。
 * @updated 2026-12-22T04:34:00-08:00
 */
import type { LookupAddress, LookupOptions } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest, type RequestOptions as HttpsRequestOptions } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { AppError } from '#shared/errors.js';
import { cancelQuietly } from '#shared/utils/async.js';

export const MAX_REDIRECT_HOPS = 5;

export const OFFICIAL_WHITELIST_HOSTS: ReadonlySet<string> = new Set([
  'registry.npmjs.org',
  'registry.npmmirror.com',
  'cdn.npmmirror.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SENSITIVE_REDIRECT_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie']);

export function isOfficialWhitelistedHost(hostname: string): boolean {
  return OFFICIAL_WHITELIST_HOSTS.has(hostname.toLowerCase());
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  const [a = 0, b = 0, c = 0] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function parseIpv6Hextets(raw: string): number[] | null {
  const noZone = raw.split('%')[0] ?? raw;
  let working = noZone.toLowerCase();
  const lastColon = working.lastIndexOf(':');
  if (lastColon >= 0 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Part = working.slice(lastColon + 1);
    if (isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split('.').map((p) => Number.parseInt(p, 10));
    const hi = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
    const lo = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;

  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (full.length !== 8) return null;
  const hextets: number[] = [];
  for (const part of full) {
    const val = Number.parseInt(part, 16);
    if (!Number.isFinite(val) || val < 0 || val > 0xffff) return null;
    hextets.push(val);
  }
  return hextets;
}

function hextetsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isPrivateOrReservedIp(host: string): boolean {
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const lower = bare.toLowerCase();
  const ipVersion = isIP(lower);
  if (ipVersion === 4) return isPrivateIpv4(lower);
  if (ipVersion === 6) {
    const h = parseIpv6Hextets(lower);
    if (!h) return true;
    const [h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, h6 = 0, h7 = 0] = h;
    // ::/128 and ::1/128
    if (
      h0 === 0 &&
      h1 === 0 &&
      h2 === 0 &&
      h3 === 0 &&
      h4 === 0 &&
      h5 === 0 &&
      h6 === 0 &&
      h7 <= 1
    ) {
      return true;
    }
    // ::ffff:0:0/96 (IPv4-mapped) & ::ffff:0:0:0/96 (IPv4-translated RFC 2765)
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
      return isPrivateIpv4(hextetsToIpv4(h6, h7));
    }
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) {
      return isPrivateIpv4(hextetsToIpv4(h6, h7));
    }
    // 64:ff9b::/96 (NAT64) & 64:ff9b:1::/48
    if (
      h0 === 0x0064 &&
      h1 === 0xff9b &&
      (h2 === 1 || (h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0))
    ) {
      return h2 === 1 ? true : isPrivateIpv4(hextetsToIpv4(h6, h7));
    }
    // 2002::/16 (6to4)
    if (h0 === 0x2002) return isPrivateIpv4(hextetsToIpv4(h1, h2));
    // 100::/64 (discard), 2001:db8::/32 (docs), fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;
    if (h0 === 0x2001 && h1 === 0x0db8) return true;
    if ((h0 & 0xfe00) === 0xfc00) return true;
    if ((h0 & 0xffc0) === 0xfe80) return true;
    if ((h0 & 0xff00) === 0xff00) return true;
    return false;
  }
  return false;
}

export function assertSafeExternalHttpsUrl(rawUrl: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError('INVALID_INPUT', `${label}不是合法的 URL: ${rawUrl}`, 400);
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError('INVALID_INPUT', `${label}仅允许使用 HTTPS 协议。`, 400);
  }
  if (parsed.username || parsed.password) {
    throw new AppError('INVALID_INPUT', `${label}不允许包含内嵌认证凭据。`, 400);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    isPrivateOrReservedIp(hostname)
  ) {
    throw new AppError('INVALID_INPUT', `${label}不允许指向回环或内网地址: ${hostname}`, 400);
  }
  return parsed;
}

export function shouldUseHttpsProxyForHost(env: NodeJS.ProcessEnv, hostname: string): boolean {
  const proxy = env.HTTPS_PROXY?.trim() || env.https_proxy?.trim();
  if (!proxy) return false;
  const noProxyRaw = env.NO_PROXY?.trim() || env.no_proxy?.trim();
  if (!noProxyRaw) return true;
  const target = hostname.toLowerCase().replace(/^\[|\]$/gu, '');
  for (const rawEntry of noProxyRaw.split(',')) {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry) continue;
    if (entry === '*') return false;
    const hostPart = entry.replace(/:\d+$/u, '');
    const normalized = hostPart.startsWith('.') ? hostPart.slice(1) : hostPart;
    if (!normalized) continue;
    if (target === normalized || target.endsWith(`.${normalized}`)) {
      return false;
    }
  }
  return true;
}

function stripCrossOriginHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!SENSITIVE_REDIRECT_HEADERS.has(key.toLowerCase())) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export type AsyncDnsResolver = (hostname: string) => Promise<readonly LookupAddress[]>;

export type NodeLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

export type SafeDnsLookupFn = (
  hostname: string,
  options: LookupOptions,
  callback: NodeLookupCallback,
) => void;

export function createSafeDnsLookup(resolver?: AsyncDnsResolver): SafeDnsLookupFn {
  const resolveAll: AsyncDnsResolver =
    resolver ?? (async (hostname: string) => dnsLookup(hostname, { all: true, verbatim: true }));

  return (hostname, options, callback) => {
    void resolveAll(hostname)
      .then((records) => {
        if (records.length === 0) {
          callback(
            new AppError(
              'INVALID_INPUT',
              `DNS 解析未返回可用地址: ${hostname}`,
              400,
            ) as NodeJS.ErrnoException,
            '',
          );
          return;
        }
        for (const rec of records) {
          if (isPrivateOrReservedIp(rec.address)) {
            callback(
              new AppError(
                'INVALID_INPUT',
                `域名 ${hostname} 解析到私网或保留地址 (${rec.address})，已拦截。`,
                400,
              ) as NodeJS.ErrnoException,
              '',
            );
            return;
          }
        }
        if (options.all) {
          callback(null, [...records]);
          return;
        }
        const first = records[0];
        if (!first) {
          callback(
            new AppError(
              'INVALID_INPUT',
              `DNS 解析未返回可用地址: ${hostname}`,
              400,
            ) as NodeJS.ErrnoException,
            '',
          );
          return;
        }
        callback(null, first.address, first.family);
      })
      .catch((error) => {
        callback(error as NodeJS.ErrnoException, '');
      });
  };
}

export interface SafeDownloadOptions {
  readonly url: string;
  readonly label: string;
  readonly headers?: Record<string, string>;
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly fetchImpl?: typeof fetch;
  readonly dnsResolver?: AsyncDnsResolver;
  readonly env?: NodeJS.ProcessEnv;
}

export interface SafeDownloadResult {
  readonly finalUrl: string;
  readonly status: number;
  readonly contentLength: number | null;
  readonly stream: Readable;
}

interface HopResponse {
  readonly status: number;
  readonly location: string | null;
  readonly contentLength: number | null;
  readonly stream: Readable;
  readonly cancel: () => void;
}

async function performFetchHop(
  parsedUrl: URL,
  headers: Record<string, string> | undefined,
  remainingMs: number,
  fetchImpl: typeof fetch,
): Promise<HopResponse> {
  const response = await fetchImpl(parsedUrl.toString(), {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(Math.max(1, remainingMs)),
  });
  const location = response.headers.get('location');
  const rawLen = response.headers.get('content-length');
  const parsedLen = rawLen ? Number.parseInt(rawLen, 10) : NaN;
  const contentLength = Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null;

  if (REDIRECT_STATUSES.has(response.status)) {
    await cancelQuietly(response.body);
    return {
      status: response.status,
      location,
      contentLength,
      stream: Readable.from([]),
      cancel: () => undefined,
    };
  }

  const stream = response.body
    ? Readable.fromWeb(response.body as NodeWebReadableStream<Uint8Array>)
    : Readable.from([]);
  return {
    status: response.status,
    location,
    contentLength,
    stream,
    cancel: () => {
      stream.destroy();
    },
  };
}

async function performPinnedHttpsHop(
  parsedUrl: URL,
  headers: Record<string, string> | undefined,
  remainingMs: number,
  dnsResolver?: AsyncDnsResolver,
): Promise<HopResponse> {
  const safeLookup = createSafeDnsLookup(dnsResolver);
  const bareHost = parsedUrl.hostname.replace(/^\[|\]$/gu, '');
  const sni = isIP(bareHost) ? undefined : bareHost;

  return new Promise<HopResponse>((resolvePromise, rejectPromise) => {
    let settled = false;
    let activeRes: Readable | null = null;
    const req = httpsRequest(
      {
        protocol: 'https:',
        hostname: bareHost,
        port: parsedUrl.port ? Number.parseInt(parsedUrl.port, 10) : 443,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'GET',
        headers,
        servername: sni,
        lookup: safeLookup as HttpsRequestOptions['lookup'],
      },
      (res) => {
        activeRes = res;
        const status = res.statusCode ?? 0;
        const locHeader = res.headers.location;
        const location = Array.isArray(locHeader) ? (locHeader[0] ?? null) : (locHeader ?? null);
        const lenHeader = res.headers['content-length'];
        const parsedLen = typeof lenHeader === 'string' ? Number.parseInt(lenHeader, 10) : NaN;
        const contentLength = Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null;
        if (REDIRECT_STATUSES.has(status)) {
          clearTimeout(deadlineTimer);
          res.resume();
          settled = true;
          resolvePromise({
            status,
            location,
            contentLength,
            stream: Readable.from([]),
            cancel: () => undefined,
          });
          return;
        }
        res.once('end', () => clearTimeout(deadlineTimer));
        res.once('close', () => clearTimeout(deadlineTimer));
        res.once('error', () => clearTimeout(deadlineTimer));
        settled = true;
        resolvePromise({
          status,
          location,
          contentLength,
          stream: res,
          cancel: () => {
            clearTimeout(deadlineTimer);
            res.destroy();
            req.destroy();
          },
        });
      },
    );

    const deadlineTimer = setTimeout(
      () => {
        const err = new AppError('TIMEOUT', `请求超时: ${bareHost}`, 504);
        activeRes?.destroy(err);
        req.destroy(err);
      },
      Math.max(1, remainingMs),
    );

    req.on('error', (err) => {
      clearTimeout(deadlineTimer);
      if (!settled) {
        settled = true;
        rejectPromise(err);
      }
    });
    req.end();
  });
}

export async function safeDownloadStream(
  options: SafeDownloadOptions,
): Promise<SafeDownloadResult> {
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECT_HOPS;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const deadline = Date.now() + timeoutMs;
  const env = options.env ?? process.env;
  let currentUrl = assertSafeExternalHttpsUrl(options.url, options.label);
  let currentHeaders = options.headers ? { ...options.headers } : undefined;
  const startedInOfficialWhitelist = isOfficialWhitelistedHost(currentUrl.hostname);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new AppError('TIMEOUT', `${options.label}请求超时。`, 504);
    }
    const useFetchChannel =
      startedInOfficialWhitelist ||
      Boolean(options.fetchImpl) ||
      shouldUseHttpsProxyForHost(env, currentUrl.hostname);
    const response = useFetchChannel
      ? await performFetchHop(currentUrl, currentHeaders, remainingMs, options.fetchImpl ?? fetch)
      : await performPinnedHttpsHop(currentUrl, currentHeaders, remainingMs, options.dnsResolver);

    if (REDIRECT_STATUSES.has(response.status)) {
      if (hop >= maxRedirects) {
        throw new AppError(
          'INVALID_INPUT',
          `${options.label}重定向次数超过上限 (${maxRedirects})。`,
          400,
        );
      }
      if (!response.location) {
        throw new AppError('INVALID_INPUT', `${options.label}重定向响应缺少 Location 头。`, 400);
      }
      let nextRaw: string;
      try {
        nextRaw = new URL(response.location, currentUrl).toString();
      } catch {
        throw new AppError(
          'INVALID_INPUT',
          `${options.label}重定向 Location 非法: ${response.location}`,
          400,
        );
      }
      const nextUrl = assertSafeExternalHttpsUrl(nextRaw, `${options.label}重定向地址`);
      if (startedInOfficialWhitelist && !isOfficialWhitelistedHost(nextUrl.hostname)) {
        throw new AppError(
          'INVALID_INPUT',
          `${options.label}不允许从官方白名单源重定向至非白名单域名: ${nextUrl.hostname}`,
          400,
        );
      }
      if (nextUrl.origin !== currentUrl.origin) {
        currentHeaders = stripCrossOriginHeaders(currentHeaders);
      }
      currentUrl = nextUrl;
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      response.cancel();
      throw new AppError(
        'UPSTREAM_ERROR',
        `${options.label}返回 HTTP ${response.status} (${currentUrl.hostname})`,
        502,
      );
    }

    return {
      finalUrl: currentUrl.toString(),
      status: response.status,
      contentLength: response.contentLength,
      stream: response.stream,
    };
  }

  throw new AppError(
    'INVALID_INPUT',
    `${options.label}重定向次数超过上限 (${maxRedirects})。`,
    400,
  );
}

export async function safeFetchBuffer(
  options: SafeDownloadOptions & { readonly maxBytes?: number },
): Promise<{ readonly finalUrl: string; readonly buffer: Buffer }> {
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const deadline = Date.now() + timeoutMs;
  const result = await safeDownloadStream(options);
  const chunks: Buffer[] = [];
  let total = 0;
  const timer = setTimeout(
    () => {
      result.stream.destroy(new AppError('TIMEOUT', `${options.label}读取超时。`, 504));
    },
    Math.max(1, deadline - Date.now()),
  );
  try {
    for await (const chunk of result.stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        result.stream.destroy();
        throw new AppError('FILE_TOO_LARGE', `${options.label}响应体积超过安全上限。`, 413);
      }
      chunks.push(buf);
    }
  } finally {
    clearTimeout(timer);
  }
  return {
    finalUrl: result.finalUrl,
    buffer: Buffer.concat(chunks),
  };
}
