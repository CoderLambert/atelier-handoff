/**
 * @file 实现 Apifox 开放 API 同步器，从 Apifox 导出 OpenAPI 数据并按 source 元数据幂等合并到本地集合。
 * @implementation 使用宿主加密凭据库读取 APIFOX_ACCESS_TOKEN，接入统一 SSRF 与 pinned DNS 安全 HTTP 执行器，调用 https://api.apifox.com/v1/projects/{projectId}/export-openapi（支持指定目录/分支），严格手动校验 3xx 跳转且禁止重定向透传 Authorization。
 * @updated 2026-12-26T00:36:00-06:00
 */
import { importOpenApiDocument, mergeImportedCollection } from '../shared/importers.js';
import { isSensitiveHeaderName, redactSecretsInString, redactUrl } from '../shared/redaction.js';
import { validateRequestUrlSafety } from '../shared/ssrf.js';
import { DEFAULT_HTTP_TIMEOUT_MS, type ApiCollection, type ApifoxConfig } from '../shared/types.js';
import { createSafeTransport, type DnsLookupFn } from './safe-http.js';

const MAX_APIFOX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface ApifoxSyncOptions {
  config: ApifoxConfig;
  token: string;
  existingCollections: readonly ApiCollection[];
  blockCloudMetadata?: boolean;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

export interface ApifoxSyncResult {
  collections: ApiCollection[];
  collectionId: string;
  collectionName: string;
  added: number;
  updated: number;
  totalEndpoints: number;
  syncedAt: string;
}

function stripAuthAndSensitiveHeaders(
  headers: Readonly<Record<string, string>>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (
      lower === 'authorization' ||
      lower === 'proxy-authorization' ||
      isSensitiveHeaderName(key)
    ) {
      continue;
    }
    next[key] = val;
  }
  return next;
}

export async function syncApifoxProject(options: ApifoxSyncOptions): Promise<ApifoxSyncResult> {
  const {
    config,
    token,
    existingCollections,
    blockCloudMetadata = true,
    fetchImpl = fetch,
    dnsLookup,
  } = options;
  const projectId = config.projectId.trim();
  if (!projectId) {
    throw new Error('Apifox Project ID is required.');
  }
  if (!token.trim()) {
    throw new Error('Apifox Access Token is not configured in credentials vault.');
  }

  const baseUrl = (config.baseUrl || 'https://api.apifox.com').trim().replace(/\/+$/u, '');
  const locale = config.locale || 'zh-CN';
  const endpointUrl = `${baseUrl}/v1/projects/${encodeURIComponent(projectId)}/export-openapi?locale=${encodeURIComponent(locale)}`;

  const initialSafety = validateRequestUrlSafety(endpointUrl, { blockCloudMetadata });
  if (!initialSafety.allowed || !initialSafety.parsed) {
    throw new Error(initialSafety.reason || `Blocked Apifox URL: ${redactUrl(endpointUrl)}`);
  }

  const scope: Record<string, unknown> = config.folderId?.trim()
    ? {
        type: 'SELECTED_FOLDERS',
        selectedFolderIds: [Number(config.folderId) || config.folderId.trim()],
      }
    : { type: 'ALL' };

  const requestBody: Record<string, unknown> = {
    scope,
    options: {
      includeApifoxExtensionProperties: false,
      addFoldersToTags: true,
    },
    oasVersion: '3.1',
    exportFormat: 'JSON',
  };
  if (config.branchId?.trim()) {
    requestBody.branchId = Number(config.branchId) || config.branchId.trim();
  }

  const transport = createSafeTransport({
    fetchImpl,
    blockCloudMetadata,
    dnsLookup,
  });

  const deadlineSignal = AbortSignal.timeout(DEFAULT_HTTP_TIMEOUT_MS);
  let currentUrl = initialSafety.parsed.toString();
  let currentMethod = 'POST';
  let currentHeaders: Record<string, string> = {
    Authorization: `Bearer ${token.trim()}`,
    'X-Apifox-Api-Version': '2024-03-28',
    'Content-Type': 'application/json',
  };
  let currentBody: string | undefined = JSON.stringify(requestBody);
  let res: Response | null = null;

  for (let hop = 0; hop <= MAX_APIFOX_REDIRECTS; hop += 1) {
    res = await transport(currentUrl, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      redirect: 'manual',
      signal: deadlineSignal,
    });

    if (!REDIRECT_STATUSES.has(res.status)) {
      break;
    }

    const location = res.headers.get('location');
    if (!location) {
      break;
    }

    await res.body?.cancel().catch(() => undefined);

    if (hop >= MAX_APIFOX_REDIRECTS) {
      throw new Error(`Apifox export failed: too many redirects (>${MAX_APIFOX_REDIRECTS}).`);
    }

    let nextUrlObj: URL;
    try {
      nextUrlObj = new URL(location, currentUrl);
    } catch {
      throw new Error(`Apifox export failed: invalid redirect location.`);
    }
    const hopSafety = validateRequestUrlSafety(nextUrlObj.toString(), { blockCloudMetadata });
    if (!hopSafety.allowed || !hopSafety.parsed) {
      throw new Error(hopSafety.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`);
    }

    // Never forward Authorization (or sensitive headers) across any redirect
    currentHeaders = stripAuthAndSensitiveHeaders(currentHeaders);

    if (
      res.status === 303 ||
      ((res.status === 301 || res.status === 302) && currentMethod === 'POST')
    ) {
      currentMethod = 'GET';
      currentBody = undefined;
      const cleanedHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(currentHeaders)) {
        const lower = k.toLowerCase();
        if (lower === 'content-type' || lower === 'content-length') continue;
        cleanedHeaders[k] = v;
      }
      currentHeaders = cleanedHeaders;
    }

    currentUrl = hopSafety.parsed.toString();
  }

  if (!res) {
    throw new Error('Apifox export failed: no response received.');
  }

  if (!res.ok) {
    const snippet = await res.text().catch(() => '');
    const redactedSnippet = redactSecretsInString(snippet.slice(0, 200), [token.trim()]);
    throw new Error(
      `Apifox export failed (HTTP ${res.status}): ${redactedSnippet || res.statusText}`,
    );
  }

  const rawText = await res.text();
  const origin = `apifox:${projectId}${config.branchId ? `:${config.branchId}` : ''}${config.folderId ? `:folder-${config.folderId}` : ''}`;
  const incoming = importOpenApiDocument(rawText, origin, 'apifox');
  const merged = mergeImportedCollection(existingCollections, incoming);
  const syncedAt = new Date().toISOString();

  return {
    collections: merged.collections,
    collectionId: merged.collectionId,
    collectionName: incoming.name,
    added: merged.added,
    updated: merged.updated,
    totalEndpoints: incoming.endpoints.length,
    syncedAt,
  };
}
