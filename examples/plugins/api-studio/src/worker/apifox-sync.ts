/**
 * @file 实现 Apifox 开放 API 同步器，从 Apifox 导出 OpenAPI 数据并按 source 元数据幂等合并到本地集合。
 * @implementation 使用宿主加密凭据库读取 APIFOX_ACCESS_TOKEN，调用 https://api.apifox.com/v1/projects/{projectId}/export-openapi（支持指定目录/分支），并复用通用 OpenAPI 导入器与幂等合并引擎。
 * @updated 2026-12-18T12:27:00-08:00
 */
import { importOpenApiDocument, mergeImportedCollection } from '../shared/importers.js';
import { DEFAULT_HTTP_TIMEOUT_MS, type ApiCollection, type ApifoxConfig } from '../shared/types.js';

export interface ApifoxSyncOptions {
  config: ApifoxConfig;
  token: string;
  existingCollections: readonly ApiCollection[];
  fetchImpl?: typeof fetch;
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

export async function syncApifoxProject(options: ApifoxSyncOptions): Promise<ApifoxSyncResult> {
  const { config, token, existingCollections, fetchImpl = fetch } = options;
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

  const res = await fetchImpl(endpointUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      'X-Apifox-Api-Version': '2024-03-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(DEFAULT_HTTP_TIMEOUT_MS),
  });

  if (!res.ok) {
    const snippet = await res.text().catch(() => '');
    throw new Error(
      `Apifox export failed (HTTP ${res.status}): ${snippet.slice(0, 200) || res.statusText}`,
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
