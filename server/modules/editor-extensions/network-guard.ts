/**
 * @file 提供扩展直装网络下载的 SSRF 逐跳重定向、官方白名单防降级与 DNS 绑定守卫。
 * @implementation 强制 redirect: manual（最多 5 跳）与相对 Location 归一化；官方白名单通道严禁 302 跳出白名单；自定义源直连走 node:https 自定义 lookup 绑 IP（兼容 Node 24 options.all 数组回调与显式 TLS SNI），配 HTTPS_PROXY 时走代理 fetch 并维持全跳 HTTPS/私网字面量校验。
 * @updated 2026-12-22T04:31:00-08:00
 */
import type { LookupAddress, LookupOptions } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { AppError } from '#shared/errors.js';

export const MAX_REDIRECT_HOPS = 5;

export const OFFICIAL_WHITELIST_HOSTS: ReadonlySet<string> = new Set([
  'registry.npmjs.org',
  'registry.npmmirror.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function isOfficialWhitelistedHost(hostname: string): boolean {
  return OFFICIAL_WHITELIST_HOSTS.has(hostname.toLowerCase());
}

export function isPrivateOrReservedIp(host: string): boolean {
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const lower = bare.toLowerCase();
  const ipVersion = isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map((p) => Number.parseInt(p, 10));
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
    if (a >= 224) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (/^fe[89ab]/u.test(lower)) return true;
    if (lower.startsWith('ff')) return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice('::ffff:'.length);
      if (isIP(mapped) === 4) {
        return isPrivateOrReservedIp(mapped);
      }
      const hexPair = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u.exec(mapped);
      if (hexPair && hexPair[1] && hexPair[2]) {
        const hi = Number.parseInt(hexPair[1], 16);
        const lo = Number.parseInt(hexPair[2], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIp(ipv4);
      }
    }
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
    resolver ??
    (async (hostname: string) => {
      const records = await dnsLookup(hostname, { all: true, verbatim: true });
      return records;
    });

  return (hostname, options, callback) => {
    void resolveAll(hostname)
      .then((records) => {
        if (records.length === 0) {
          callback(
            new AppError('INVALID_INPUT', `DNS 解析未返回可用地址: ${hostname}`, 400) as NodeJS.ErrnoException,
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
            new AppError('INVALID_INPUT', `DNS 解析未返回可用地址: ${hostname}`, 400) as NodeJS.ErrnoException,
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

function hasProxyEnv(env: NodeJS.ProcessEnv): boolean {
  return Boolean(
    env.HTTPS_PROXY?.trim() ||
      env.https_proxy?.trim() ||
      env.HTTP_PROXY?.trim() ||
      env.http_proxy?.trim(),
  );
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
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<HopResponse> {
  const response = await fetchImpl(parsedUrl.toString(), {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const location = response.headers.get('location');
  const rawLen = response.headers.get('content-length');
  const parsedLen = rawLen ? Number.parseInt(rawLen, 10) : NaN;
  const contentLength = Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null;

  if (REDIRECT_STATUSES.has(response.status)) {
    await response.body?.cancel().catch(() => undefined);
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
  timeoutMs: number,
  dnsResolver?: AsyncDnsResolver,
): Promise<HopResponse> {
  const safeLookup = createSafeDnsLookup(dnsResolver);
  return new Promise<HopResponse>((resolvePromise, rejectPromise) => {
    const req = httpsRequest(
      {
        protocol: 'https:',
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number.parseInt(parsedUrl.port, 10) : 443,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'GET',
        headers,
        servername: parsedUrl.hostname,
        lookup: safeLookup as Parameters<typeof httpsRequest>[0]['lookup'],
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const locHeader = res.headers.location;
        const location = Array.isArray(locHeader) ? (locHeader[0] ?? null) : (locHeader ?? null);
        const lenHeader = res.headers['content-length'];
        const parsedLen = typeof lenHeader === 'string' ? Number.parseInt(lenHeader, 10) : NaN;
        const contentLength = Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null;
        if (REDIRECT_STATUSES.has(status)) {
          res.resume();
          resolvePromise({
            status,
            location,
            contentLength,
            stream: Readable.from([]),
            cancel: () => undefined,
          });
          return;
        }
        resolvePromise({
          status,
          location,
          contentLength,
          stream: res,
          cancel: () => {
            res.destroy();
            req.destroy();
          },
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new AppError('TIMEOUT', `请求超时: ${parsedUrl.hostname}`, 504));
    });
    req.on('error', (err) => {
      rejectPromise(err);
    });
    req.end();
  });
}

export async function safeDownloadStream(
  options: SafeDownloadOptions,
): Promise<SafeDownloadResult> {
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECT_HOPS;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const env = options.env ?? process.env;
  let currentUrl = assertSafeExternalHttpsUrl(options.url, options.label);
  const startedInOfficialWhitelist = isOfficialWhitelistedHost(currentUrl.hostname);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const useFetchChannel =
      startedInOfficialWhitelist || Boolean(options.fetchImpl) || hasProxyEnv(env);
    const response = useFetchChannel
      ? await performFetchHop(currentUrl, options.headers, timeoutMs, options.fetchImpl ?? fetch)
      : await performPinnedHttpsHop(currentUrl, options.headers, timeoutMs, options.dnsResolver);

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
      const nextRaw = new URL(response.location, currentUrl).toString();
      const nextUrl = assertSafeExternalHttpsUrl(nextRaw, `${options.label}重定向地址`);
      if (startedInOfficialWhitelist && !isOfficialWhitelistedHost(nextUrl.hostname)) {
        throw new AppError(
          'INVALID_INPUT',
          `${options.label}不允许从官方白名单源重定向至非白名单域名: ${nextUrl.hostname}`,
          400,
        );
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
  const result = await safeDownloadStream(options);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of result.stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      result.stream.destroy();
      throw new AppError('FILE_TOO_LARGE', `${options.label}响应体积超过安全上限。`, 413);
    }
    chunks.push(buf);
  }
  return {
    finalUrl: result.finalUrl,
    buffer: Buffer.concat(chunks),
  };
}
