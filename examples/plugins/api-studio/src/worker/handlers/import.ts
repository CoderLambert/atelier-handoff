/**
 * @file examples/plugins/api-studio/src/worker/handlers/import.ts
 * @implementation 处理 Apifox 同步、规范导入解析/预览、官方模板库导入与工作区扫描 Worker RPC。
 * @updated 2026-12-26T10:15:00-06:00
 */

import {
  autoImportSpec,
  computeCollectionMergeDiff,
  filterIncomingCollectionByKeys,
  mergeImportedCollection,
} from '../../shared/importers.js';
import { findHubTemplateById } from '../../shared/hub-templates.js';
import { redactUrl } from '../../shared/redaction.js';
import { syncApifoxProject } from '../apifox-sync.js';
import { apifoxTokenCredentialKey } from '../host-bridge.js';
import {
  MAX_OFFICIAL_HUB_SPEC_BYTES,
  MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS,
  fetchRemoteSpecSafely,
} from '../http-executor.js';
import { buildSafeSnapshot } from '../credentials.js';
import {
  PROJECT_ID,
  bridge,
  getCollectionIndexPayload,
  listAllCollectionSummaries,
  mockServer,
  officialHubSpecCache,
  persistMergedCollection,
  runWorkspaceScan,
  workerState,
} from '../runtime-state.js';

export async function handleImportRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'apifox.setConfig': {
      const projectId = String(input.projectId ?? '').trim();
      const baseUrl =
        String(input.baseUrl ?? 'https://api.apifox.com').trim() || 'https://api.apifox.com';
      const branchId =
        typeof input.branchId === 'string' && input.branchId.trim()
          ? input.branchId.trim()
          : undefined;
      const folderId =
        typeof input.folderId === 'string' && input.folderId.trim()
          ? input.folderId.trim()
          : undefined;
      const locale =
        typeof input.locale === 'string' && input.locale.trim() ? input.locale.trim() : 'zh-CN';
      workerState.apifoxConfig = {
        ...workerState.apifoxConfig,
        baseUrl,
        projectId,
        branchId,
        folderId,
        locale,
      };
      workerState.studioDb?.setMeta('apifoxConfig', workerState.apifoxConfig);

      if (typeof input.token === 'string') {
        const trimmed = input.token.trim();
        if (trimmed) {
          await bridge.hostCall('credentials', 'set', {
            key: apifoxTokenCredentialKey(PROJECT_ID),
            value: trimmed,
          });
        } else {
          await bridge.hostCall('credentials', 'delete', {
            key: apifoxTokenCredentialKey(PROJECT_ID),
          });
        }
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }

    case 'apifox.sync': {
      const token = await bridge.hostCall<string | null>('credentials', 'get', {
        key: apifoxTokenCredentialKey(PROJECT_ID),
      });
      if (typeof token !== 'string' || !token.trim()) {
        throw new Error('Please configure your Apifox Access Token in Settings first.');
      }
      const syncResult = await syncApifoxProject({
        config: workerState.apifoxConfig,
        token,
        existingCollections: workerState.collections,
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
      workerState.collections = syncResult.collections;
      workerState.apifoxConfig = {
        ...workerState.apifoxConfig,
        lastSyncedAt: syncResult.syncedAt,
        hasToken: true,
      };
      workerState.studioDb?.setMeta('apifoxConfig', workerState.apifoxConfig);
      persistMergedCollection(syncResult.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      bridge.emitEvent('state.updated', {
        reason: 'apifox.sync',
        collectionId: syncResult.collectionId,
      });
      if (workerState.studioDb) {
        const { collections: _fullCols, ...restSync } = syncResult;
        return {
          ...restSync,
          collectionIndex: getCollectionIndexPayload(syncResult.collectionId),
          collections: listAllCollectionSummaries(),
          snapshot,
        };
      }
      return {
        ...syncResult,
        snapshot,
      };
    }

    case 'import.previewParse': {
      const content = String(input.content ?? '');
      const origin =
        typeof input.origin === 'string' && input.origin.trim() ? input.origin.trim() : 'import';
      const parsed = autoImportSpec(content, origin);
      if (parsed.kind === 'curl') {
        throw new Error(
          'Diff preview is only available for OpenAPI, Swagger, or Postman collections.',
        );
      }
      const diff = computeCollectionMergeDiff(workerState.collections, parsed.collection);
      return {
        kind: parsed.kind,
        content,
        origin,
        diff,
      };
    }

    case 'import.previewUrl': {
      const rawUrl = String(input.url ?? '').trim();
      if (!rawUrl) {
        throw new Error('Remote spec URL is required.');
      }
      const fetched = await fetchRemoteSpecSafely({
        url: rawUrl,
        blockCloudMetadata: true,
      });
      const safeFinalUrl = redactUrl(fetched.finalUrl);
      const origin = `url:${safeFinalUrl}`;
      const parsed = autoImportSpec(fetched.text, origin);
      if (parsed.kind === 'curl') {
        throw new Error('Remote URL did not return an OpenAPI, Swagger, or Postman specification.');
      }
      const diff = computeCollectionMergeDiff(workerState.collections, parsed.collection);
      return {
        kind: parsed.kind,
        finalUrl: safeFinalUrl,
        content: fetched.text,
        origin,
        diff,
      };
    }

    case 'import.parse': {
      const content = String(input.content ?? '');
      const origin =
        typeof input.origin === 'string' && input.origin.trim() ? input.origin.trim() : 'import';
      const parsed = autoImportSpec(content, origin);
      if (parsed.kind === 'curl') {
        return parsed;
      }
      const selectedKeys = Array.isArray(input.selectedKeys)
        ? input.selectedKeys.filter((k): k is string => typeof k === 'string' && k.length > 0)
        : null;
      const collectionToMerge = selectedKeys
        ? filterIncomingCollectionByKeys(parsed.collection, new Set(selectedKeys))
        : parsed.collection;
      if (selectedKeys && collectionToMerge.endpoints.length === 0) {
        throw new Error('No endpoints selected to import.');
      }
      const merged = mergeImportedCollection(
        workerState.collections,
        collectionToMerge,
        selectedKeys ? { preserveUnmatched: true } : undefined,
      );
      workerState.collections = merged.collections;
      persistMergedCollection(merged.collectionId);
      workerState.activeCollectionId = merged.collectionId;
      workerState.studioDb?.setMeta('activeCollectionId', merged.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        ...(workerState.studioDb
          ? {
              collectionIndex: getCollectionIndexPayload(merged.collectionId),
              collections: listAllCollectionSummaries(),
            }
          : {}),
        snapshot,
      };
    }

    case 'import.fetchUrl': {
      const rawUrl = String(input.url ?? '').trim();
      if (!rawUrl) {
        throw new Error('Remote spec URL is required.');
      }
      const fetched = await fetchRemoteSpecSafely({
        url: rawUrl,
        blockCloudMetadata: true,
      });
      const safeFinalUrl = redactUrl(fetched.finalUrl);
      const parsed = autoImportSpec(fetched.text, `url:${safeFinalUrl}`);
      if (parsed.kind === 'curl') {
        throw new Error('Remote URL did not return an OpenAPI, Swagger, or Postman specification.');
      }
      const merged = mergeImportedCollection(workerState.collections, parsed.collection);
      workerState.collections = merged.collections;
      persistMergedCollection(merged.collectionId);
      workerState.activeCollectionId = merged.collectionId;
      workerState.studioDb?.setMeta('activeCollectionId', merged.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      bridge.emitEvent('state.updated', {
        reason: 'import.fetchUrl',
        collectionId: merged.collectionId,
      });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        finalUrl: safeFinalUrl,
        ...(workerState.studioDb
          ? {
              collectionIndex: getCollectionIndexPayload(merged.collectionId),
              collections: listAllCollectionSummaries(),
            }
          : {}),
        snapshot,
      };
    }

    case 'hub.importOfficialSpec': {
      const templateId = String(input.templateId ?? '').trim();
      const forceRefresh = input.forceRefresh === true;
      const tpl = findHubTemplateById(templateId);
      if (!tpl) {
        throw new Error(`Unknown API Hub template: ${templateId || '(empty)'}.`);
      }
      if (!tpl.officialSpecUrl) {
        throw new Error(`Template "${tpl.name}" does not have an official remote OpenAPI URL.`);
      }

      let cached = false;
      let specText: string;
      let safeFinalUrl: string;
      let sizeBytes: number;

      const cacheHit = !forceRefresh ? officialHubSpecCache.get(tpl.id) : null;
      if (cacheHit) {
        cached = true;
        specText = cacheHit.text;
        safeFinalUrl = cacheHit.finalUrl;
        sizeBytes = cacheHit.sizeBytes;
      } else {
        const fetched = await fetchRemoteSpecSafely({
          url: tpl.officialSpecUrl,
          blockCloudMetadata: true,
          maxBytes: MAX_OFFICIAL_HUB_SPEC_BYTES,
          timeoutMs: MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS,
        });
        specText = fetched.text;
        safeFinalUrl = redactUrl(fetched.finalUrl);
        sizeBytes = fetched.sizeBytes;
      }

      const parsed = autoImportSpec(specText, `api-hub-official:${tpl.id}`);
      if (parsed.kind === 'curl') {
        throw new Error(
          'Official Hub spec URL did not return an OpenAPI, Swagger, or Postman specification.',
        );
      }
      if (!cached) {
        officialHubSpecCache.set(tpl.id, {
          text: specText,
          finalUrl: safeFinalUrl,
          sizeBytes,
        });
      }
      const merged = mergeImportedCollection(workerState.collections, parsed.collection);
      workerState.collections = merged.collections;
      workerState.activeCollectionId = merged.collectionId;
      const persistedCol = workerState.collections.find((c) => c.id === merged.collectionId);
      if (workerState.studioDb && persistedCol) {
        workerState.studioDb.upsertCollection(persistedCol);
        workerState.studioDb.setMeta('activeCollectionId', merged.collectionId);
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const compactResponse = input.compactResponse === true;
      const snapshot = compactResponse ? undefined : await buildSafeSnapshot();
      bridge.emitEvent('state.updated', {
        reason: 'hub.importOfficialSpec',
        templateId: tpl.id,
        collectionId: merged.collectionId,
      });
      return {
        kind: parsed.kind,
        templateId: tpl.id,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        endpointCount: parsed.collection.endpoints.length,
        folderCount: parsed.collection.folders.length,
        finalUrl: safeFinalUrl,
        sizeBytes,
        cached,
        ...(compactResponse
          ? {
              collectionIndex: getCollectionIndexPayload(merged.collectionId),
              collections: listAllCollectionSummaries(),
            }
          : { snapshot }),
      };
    }

    case 'workspace.scan': {
      const scanResult = await runWorkspaceScan();
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      bridge.emitEvent('state.updated', { reason: 'workspace.scan' });
      return {
        ...scanResult,
        ...(workerState.studioDb
          ? {
              collections: listAllCollectionSummaries(),
              activeCollectionIndex: workerState.activeCollectionId
                ? getCollectionIndexPayload(workerState.activeCollectionId)
                : null,
            }
          : {}),
        snapshot,
      };
    }

    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}
