/**
 * @file 提供带 SSRF 内网防护、正文提取与短期缓存的只读网页抓取工具（web_fetch）。
 * @implementation 校验公开 http/https URL 并解析 DNS 拦截本机/私网/链路本地地址，手动校验每一跳重定向，限流读取 HTML/文本/JSON 并提取干净正文与标题。
 * @updated 2026-12-01T07:45:00-06:00
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import { AppError } from '../shared/types.js';
import { readBoundedResponseBytes } from './modules/providers/transport-types.js';

export const webFetchArgs = {
  url: z.string().trim().min(1).max(2048),
  maxChars: z.number().int().min(500).max(24_000).optional(),
};

export interface WebFetchResult {
  url: string;
  finalUrl: string;
  title?: string;
  contentType: string;
  content: string;
  fetchedAt: string;
  truncated: boolean;
}

export interface WebFetchOptions {
  /** Only for unit tests against loopback fixture servers; never exposed to MCP callers. */
  allowPrivateNetwork?: boolean;
  disableCache?: boolean;
}

const DEFAULT_MAX_CHARS = 12_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 15_000;
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 48;

const ALLOWED_CONTENT_TYPES = [
  'text/html',
  'application/xhtml+xml',
  'text/plain',
  'text/markdown',
  'application/json',
  'application/xml',
  'text/xml',
];

const fetchCache = new Map<string, { expiresAt: number; result: WebFetchResult }>();

export function clearWebFetchCache(): void {
  fetchCache.clear();
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark 198.18.0.0/15
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const version = isIP(ip);
  if (version === 4) return isBlockedIpv4(ip);
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 ::ffff:a.b.c.d or ::ffff:xxxx:yyyy
    if (ip.startsWith('::ffff:')) {
      const tail = ip.slice('::ffff:'.length);
      if (isIP(tail) === 4) return isBlockedIpv4(tail);
      const hexParts = tail.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0]!, 16);
        const lo = parseInt(hexParts[1]!, 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isBlockedIpv4(ipv4);
        }
      }
      return true;
    }
    const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
    if (Number.isNaN(firstHextet)) return true;
    // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

async function assertSafeFetchUrl(rawUrl: string, allowPrivateNetwork: boolean): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(
      'WEB_FETCH_INVALID_URL',
      '网页地址格式无效，请提供完整的 http 或 https URL。',
      400,
    );
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError('WEB_FETCH_INVALID_URL', '仅支持抓取 http 或 https 公开网页。', 400);
  }
  if (parsed.username || parsed.password) {
    throw new AppError('WEB_FETCH_INVALID_URL', '不允许抓取包含内嵌账号密码的 URL。', 400);
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) {
    throw new AppError('WEB_FETCH_INVALID_URL', '网页地址缺少主机名。', 400);
  }

  if (allowPrivateNetwork) {
    return parsed;
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new AppError('WEB_FETCH_BLOCKED', '禁止抓取本机或内网域名地址。', 403);
  }

  const bareHost = host.replace(/^\[|\]$/g, '');
  if (isIP(bareHost)) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new AppError('WEB_FETCH_BLOCKED', '禁止抓取本机、私网或保留网段 IP 地址。', 403);
    }
    return parsed;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(bareHost, { all: true });
  } catch {
    throw new AppError('WEB_FETCH_UNAVAILABLE', `无法解析目标域名：${bareHost}。`, 502);
  }
  if (!addresses.length || addresses.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new AppError('WEB_FETCH_BLOCKED', '目标域名解析到非公开网络地址，已拒绝抓取。', 403);
  }
  return parsed;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&#(\d+);/gu, (_, code: string) => {
      const num = Number(code);
      return Number.isFinite(num) && num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : '';
    })
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) => {
      const num = parseInt(hex, 16);
      return Number.isFinite(num) && num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : '';
    });
}

export function extractReadableHtml(html: string): { title?: string; content: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu);
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1].replace(/\s+/gu, ' ').trim()).slice(0, 300) || undefined
    : undefined;

  const cleaned = html
    .replace(/<!--[\s\S]*?-->/gu, ' ')
    .replace(/<(script|style|noscript|svg|iframe|canvas|template)\b[^>]*>[\s\S]*?<\/\1>/giu, ' ')
    .replace(/<(nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/giu, ' ')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(p|div|section|article|main|li|tr|h[1-6]|blockquote|pre)>/giu, '\n')
    .replace(/<(h[1-6]|li)\b[^>]*>/giu, '\n')
    .replace(/<[^>]+>/gu, ' ');

  const lines = decodeHtmlEntities(cleaned)
    .split(/\r?\n/u)
    .map((line) => line.replace(/[ \t]+/gu, ' ').trim())
    .filter((line) => line.length > 0);

  return {
    ...(title ? { title } : {}),
    content: lines.join('\n'),
  };
}

function normalizeContentType(rawHeader: string | null): string {
  return (rawHeader ?? 'text/plain').split(';')[0]!.trim().toLowerCase() || 'text/plain';
}

function currentLocalDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function fetchPublicWebPage(
  input: z.infer<z.ZodObject<typeof webFetchArgs>>,
  signal: AbortSignal,
  options: WebFetchOptions = {},
): Promise<WebFetchResult> {
  const { url: rawUrl, maxChars = DEFAULT_MAX_CHARS } = z.object(webFetchArgs).parse(input);
  const allowPrivate = Boolean(options.allowPrivateNetwork);
  const cacheKey = `${rawUrl}|${maxChars}`;

  if (!options.disableCache) {
    const cached = fetchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.result };
    }
    if (cached) fetchCache.delete(cacheKey);
  }

  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]);
  let currentUrl = await assertSafeFetchUrl(rawUrl, allowPrivate);
  let response: Response | undefined;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept:
            'text/html,application/xhtml+xml,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.1',
          'User-Agent': 'Mozilla/5.0 (compatible; AtelierWebFetch/1.0)',
        },
        signal: requestSignal,
      });
    } catch (error) {
      requestSignal.throwIfAborted();
      const detail = error instanceof Error ? error.message.slice(0, 200) : '';
      throw new AppError(
        'WEB_FETCH_UNAVAILABLE',
        `抓取网页失败${detail ? `：${detail}` : ''}。`,
        502,
      );
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      void response.body?.cancel();
      if (!location || hop === MAX_REDIRECTS) {
        throw new AppError('WEB_FETCH_UNAVAILABLE', '网页重定向次数过多或缺少跳转目标。', 502);
      }
      const nextUrl = new URL(location, currentUrl).href;
      currentUrl = await assertSafeFetchUrl(nextUrl, allowPrivate);
      continue;
    }
    break;
  }

  if (!response) {
    throw new AppError('WEB_FETCH_UNAVAILABLE', '未能获取目标网页响应。', 502);
  }
  if (!response.ok) {
    void response.body?.cancel();
    throw new AppError('WEB_FETCH_UNAVAILABLE', `目标网页返回 HTTP ${response.status}。`, 502);
  }

  const contentType = normalizeContentType(response.headers.get('content-type'));
  if (!ALLOWED_CONTENT_TYPES.includes(contentType)) {
    void response.body?.cancel();
    throw new AppError(
      'WEB_FETCH_UNSUPPORTED_TYPE',
      `不支持读取该内容类型（${contentType}），仅支持 HTML、纯文本、Markdown 或 JSON。`,
      415,
    );
  }

  const body = await readBoundedResponseBytes(response, MAX_RESPONSE_BYTES);
  requestSignal.throwIfAborted();
  if (!body.ok) {
    throw new AppError('WEB_FETCH_UNAVAILABLE', '网页内容过大（超过 1 MB）或读取流中断。', 502);
  }

  let title: string | undefined;
  let extracted: string;
  if (contentType === 'text/html' || contentType === 'application/xhtml+xml') {
    const parsed = extractReadableHtml(body.text);
    title = parsed.title;
    extracted = parsed.content;
  } else {
    extracted = body.text.trim();
  }

  const truncated = extracted.length > maxChars;
  const content = truncated ? `${extracted.slice(0, maxChars)}\n...[内容已截断]` : extracted;
  const result: WebFetchResult = {
    url: rawUrl,
    finalUrl: currentUrl.href,
    ...(title ? { title } : {}),
    contentType,
    content,
    fetchedAt: currentLocalDateString(),
    truncated,
  };

  if (!options.disableCache) {
    if (fetchCache.size >= CACHE_MAX_ENTRIES) {
      const oldest = fetchCache.keys().next().value;
      if (oldest !== undefined) fetchCache.delete(oldest);
    }
    fetchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
  }

  return result;
}
