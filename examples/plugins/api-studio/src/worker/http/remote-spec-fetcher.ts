/**
 * @file 提供带 SSRF 防护与 LRU 缓存的远程 OpenAPI/Spec 安全拉取器。
 * @implementation 使用 Pinned DNS 安全传输与逐跳重定向校验拉取远程规范，并提供带 TTL 与字节上限的 Official Hub 缓存。
 * @updated 2026-12-26T19:45:00-08:00
 */
import { createSafeTransport, type DnsLookupFn } from '../safe-http.js';
import { redactUrl } from '../../shared/redaction.js';
import { validateRequestUrlSafety } from '../../shared/ssrf.js';
import { MAX_RPC_HTTP_TIMEOUT_MS } from '../../shared/types.js';
import { MAX_SSRF_REDIRECTS, REDIRECT_STATUSES, readBodyCapped } from './response-codec.js';

export const MAX_REMOTE_SPEC_BYTES = 2 * 1024 * 1024;
export const MAX_OFFICIAL_HUB_SPEC_BYTES = 25 * 1024 * 1024;
export const MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS = 30_000;
const DEFAULT_SPEC_FETCH_TIMEOUT_MS = MAX_RPC_HTTP_TIMEOUT_MS;

export interface FetchRemoteSpecOptions {
  url: string;
  timeoutMs?: number;
  maxBytes?: number;
  blockCloudMetadata?: boolean;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

export interface FetchRemoteSpecResult {
  text: string;
  finalUrl: string;
  contentType: string;
  sizeBytes: number;
}

export async function fetchRemoteSpecSafely(
  options: FetchRemoteSpecOptions,
): Promise<FetchRemoteSpecResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const dnsLookup = options.dnsLookup;
  const blockCloudMetadata = options.blockCloudMetadata !== false;
  const safeTransport = createSafeTransport({
    fetchImpl,
    blockCloudMetadata,
    dnsLookup,
  });
  const maxBytes = Math.max(
    1024,
    Math.min(options.maxBytes ?? MAX_REMOTE_SPEC_BYTES, MAX_OFFICIAL_HUB_SPEC_BYTES),
  );
  const timeoutMs = Math.max(
    1000,
    Math.min(options.timeoutMs ?? DEFAULT_SPEC_FETCH_TIMEOUT_MS, MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS),
  );

  let currentUrl = options.url.trim();
  const initialSafety = validateRequestUrlSafety(currentUrl, { blockCloudMetadata });
  if (!initialSafety.allowed || !initialSafety.parsed) {
    const safeReason = initialSafety.reason
      ? initialSafety.reason.startsWith('Invalid URL format:')
        ? `Invalid URL format: ${redactUrl(currentUrl)}`
        : initialSafety.reason
      : 'Invalid remote spec URL.';
    throw new Error(safeReason);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_SSRF_REDIRECTS; hop += 1) {
      response = await safeTransport(currentUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json, application/yaml, text/yaml, text/plain, */*',
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (!REDIRECT_STATUSES.has(response.status)) {
        break;
      }

      const location = response.headers.get('location');
      if (!location) {
        break;
      }
      if (hop >= MAX_SSRF_REDIRECTS) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(`Too many redirects (>${MAX_SSRF_REDIRECTS}) while fetching remote spec.`);
      }

      await response.body?.cancel().catch(() => undefined);
      const nextUrl = new URL(location, currentUrl).toString();
      const hopSafety = validateRequestUrlSafety(nextUrl, { blockCloudMetadata });
      if (!hopSafety.allowed || !hopSafety.parsed) {
        const safeHopReason = hopSafety.reason
          ? hopSafety.reason.startsWith('Invalid URL format:')
            ? `Invalid redirect URL format: ${redactUrl(nextUrl)}`
            : hopSafety.reason
          : 'Blocked SSRF redirect target.';
        throw new Error(safeHopReason);
      }
      currentUrl = nextUrl;
    }

    if (!response) {
      throw new Error('Failed to fetch remote spec: no response received.');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`Remote spec returned HTTP ${response.status} (${redactUrl(currentUrl)}).`);
    }

    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      const limitLabel =
        maxBytes >= 1024 * 1024
          ? `${Math.round(maxBytes / (1024 * 1024))} MB`
          : `${Math.round(maxBytes / 1024)} KB`;
      throw new Error(
        `Remote spec exceeds the ${limitLabel} size safety limit (${redactUrl(currentUrl)}).`,
      );
    }

    const body = await readBodyCapped(response, maxBytes);
    if (body.truncated) {
      const limitLabel =
        maxBytes >= 1024 * 1024
          ? `${Math.round(maxBytes / (1024 * 1024))} MB`
          : `${Math.round(maxBytes / 1024)} KB`;
      throw new Error(
        `Remote spec exceeds the ${limitLabel} size safety limit (${redactUrl(currentUrl)}).`,
      );
    }
    if (!body.text.trim()) {
      throw new Error(`Remote spec URL returned an empty body (${redactUrl(currentUrl)}).`);
    }

    return {
      text: body.text,
      finalUrl: redactUrl(currentUrl),
      contentType: response.headers.get('content-type') ?? '',
      sizeBytes: body.sizeBytes,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timed out after ${timeoutMs}ms fetching remote spec.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface OfficialHubSpecCacheEntry {
  text: string;
  finalUrl: string;
  sizeBytes: number;
  fetchedAt: number;
}

export interface OfficialHubSpecCache {
  get(templateId: string, now?: number): OfficialHubSpecCacheEntry | null;
  set(templateId: string, entry: Omit<OfficialHubSpecCacheEntry, 'fetchedAt'>, now?: number): void;
  clear(): void;
  size(): number;
}

export function createOfficialHubSpecCache(options?: {
  ttlMs?: number;
  maxEntries?: number;
  maxTotalBytes?: number;
}): OfficialHubSpecCache {
  const ttlMs = Math.max(1000, options?.ttlMs ?? 30 * 60 * 1000);
  const maxEntries = Math.max(1, options?.maxEntries ?? 4);
  const maxTotalBytes = Math.max(1024, options?.maxTotalBytes ?? 32 * 1024 * 1024);
  const entries = new Map<string, OfficialHubSpecCacheEntry>();
  let totalBytes = 0;

  const removeEntry = (key: string): void => {
    const existing = entries.get(key);
    if (!existing) return;
    entries.delete(key);
    totalBytes = Math.max(0, totalBytes - Math.max(0, existing.sizeBytes));
  };

  return {
    get(templateId: string, now = Date.now()): OfficialHubSpecCacheEntry | null {
      const hit = entries.get(templateId);
      if (!hit) return null;
      if (now - hit.fetchedAt > ttlMs) {
        removeEntry(templateId);
        return null;
      }
      entries.delete(templateId);
      entries.set(templateId, hit);
      return hit;
    },
    set(
      templateId: string,
      entry: Omit<OfficialHubSpecCacheEntry, 'fetchedAt'>,
      now = Date.now(),
    ): void {
      for (const [key, existing] of Array.from(entries.entries())) {
        if (now - existing.fetchedAt > ttlMs) {
          removeEntry(key);
        }
      }
      if (entries.has(templateId)) {
        removeEntry(templateId);
      }
      const entryBytes = Math.max(0, entry.sizeBytes);
      if (entryBytes > maxTotalBytes) {
        return;
      }
      while (
        entries.size >= maxEntries ||
        (entries.size > 0 && totalBytes + entryBytes > maxTotalBytes)
      ) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) break;
        removeEntry(oldestKey);
      }
      entries.set(templateId, {
        ...entry,
        fetchedAt: now,
      });
      totalBytes += entryBytes;
    },
    clear(): void {
      entries.clear();
      totalBytes = 0;
    },
    size(): number {
      return entries.size;
    },
  };
}
