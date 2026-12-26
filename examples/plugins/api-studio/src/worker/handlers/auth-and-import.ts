/**
 * @file examples/plugins/api-studio/src/worker/handlers/auth-and-import.ts
 * @implementation 处理端点/作用域凭据、OAuth 2.0 令牌与 PKCE、环境变量密文、Apifox 同步、规范导入导出、官方模板库、工作区扫描与 Cookie Jar RPC。
 * @updated 2026-12-26
 */

import {
  applySetCookiesToJar,
  normalizeCookieDomain,
  normalizeCookiePath,
} from '../../shared/cookie-jar.js';
import {
  autoImportSpec,
  computeCollectionMergeDiff,
  filterIncomingCollectionByKeys,
  mergeImportedCollection,
} from '../../shared/importers.js';
import { findHubTemplateById } from '../../shared/hub-templates.js';
import { redactUrl } from '../../shared/redaction.js';
import {
  type ApiCollection,
  type AuthConfig,
  type CookieJarEntry,
  type OAuth2AuthConfig,
} from '../../shared/types.js';
import { syncApifoxProject } from '../apifox-sync.js';
import {
  apifoxTokenCredentialKey,
  envSecretCredentialKey,
  oauth2TokenCredentialKey,
  scopedAuthSecretCredentialKey,
  type AuthScopeKind,
} from '../host-bridge.js';
import {
  MAX_OFFICIAL_HUB_SPEC_BYTES,
  MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS,
  fetchRemoteSpecSafely,
} from '../http-executor.js';
import { fetchOAuth2Token } from '../oauth2-service.js';
import {
  buildEnvTemplateResolver,
  buildSafeSnapshot,
  endpointAuthCredentialKey,
  isTemplateExpr,
  secretResolver,
  updateScopeOAuth2Meta,
} from '../credentials.js';
import {
  PROJECT_ID,
  bridge,
  getCollectionIndexPayload,
  listAllCollectionSummaries,
  mockServer,
  officialHubSpecCache,
  persistMergedCollection,
  pkceSessions,
  runWorkspaceScan,
  workerState,
} from '../runtime-state.js';

export async function handleAuthAndImportRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'secrets.setEndpointAuth': {
      const endpointId = String(input.endpointId ?? '').trim();
      const value = String(input.value ?? '');
      if (!endpointId) throw new Error('endpointId is required.');
      const credKey = endpointAuthCredentialKey(PROJECT_ID, endpointId);
      if (value) {
        await bridge.hostCall('credentials', 'set', { key: credKey, value });
      } else {
        await bridge.hostCall('credentials', 'delete', { key: credKey });
      }
      return { ok: true, hasStoredSecret: Boolean(value) };
    }

    case 'secrets.setScopedAuth': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      const value = String(input.value ?? '');
      if (!scopeId) throw new Error('scopeId is required.');
      const credKey = scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId);
      if (value) {
        await bridge.hostCall('credentials', 'set', { key: credKey, value });
      } else {
        await bridge.hostCall('credentials', 'delete', { key: credKey });
      }
      return { ok: true, hasStoredSecret: Boolean(value) };
    }

    case 'oauth2.fetchToken': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      const config = input.config as OAuth2AuthConfig | undefined;
      if (!scopeId || !config || config.type !== 'oauth2') {
        throw new Error('scopeId and oauth2 config are required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : workerState.activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      let clientSecret = config.clientSecret?.trim() || '';
      if (clientSecret && !isTemplateExpr(clientSecret)) {
        await bridge.hostCall('credentials', 'set', {
          key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
          value: clientSecret,
        });
      } else if (!clientSecret) {
        clientSecret = (await secretResolver.getScopedAuthSecret?.(scopeKind, scopeId)) || '';
      }
      const grantType =
        input.grantType === 'refresh_token' ? 'refresh_token' : 'client_credentials';
      const refreshToken =
        grantType === 'refresh_token'
          ? (await secretResolver.getOAuth2Token?.(scopeKind, scopeId, 'refresh')) || undefined
          : undefined;
      const tokenRes = await fetchOAuth2Token({
        config,
        grantType,
        clientSecret,
        refreshToken,
        resolveTemplate,
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
      await secretResolver.setOAuth2Tokens?.(scopeKind, scopeId, {
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken ?? refreshToken,
        expiresAt: tokenRes.expiresAt,
      });
      return {
        ok: true,
        hasAccessToken: true,
        hasRefreshToken: Boolean(tokenRes.refreshToken || refreshToken),
        hasStoredSecret: Boolean(clientSecret),
        tokenType: tokenRes.tokenType,
        scope: tokenRes.scope,
        expiresAt: tokenRes.expiresAt,
      };
    }

    case 'oauth2.startPkce': {
      const config = input.config as OAuth2AuthConfig | undefined;
      if (!config || config.type !== 'oauth2') {
        throw new Error('oauth2 config is required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : workerState.activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      return await pkceSessions.startSession(config, resolveTemplate);
    }

    case 'oauth2.pollPkce': {
      const sessionId = String(input.sessionId ?? '').trim();
      if (!sessionId) throw new Error('sessionId is required.');
      return pkceSessions.getSessionStatus(sessionId);
    }

    case 'oauth2.exchangeCode': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      const sessionId = String(input.sessionId ?? '').trim();
      const manualInput = typeof input.codeOrUrl === 'string' ? input.codeOrUrl : undefined;
      const config = input.config as OAuth2AuthConfig | undefined;
      if (!scopeId || !config || config.type !== 'oauth2') {
        throw new Error('scopeId and oauth2 config are required.');
      }
      const consumed = pkceSessions.consumeSession(sessionId, manualInput);
      const envId = typeof input.envId === 'string' ? input.envId : workerState.activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      let clientSecret = config.clientSecret?.trim() || '';
      if (clientSecret && !isTemplateExpr(clientSecret)) {
        await bridge.hostCall('credentials', 'set', {
          key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
          value: clientSecret,
        });
      } else if (!clientSecret) {
        clientSecret = (await secretResolver.getScopedAuthSecret?.(scopeKind, scopeId)) || '';
      }
      const tokenRes = await fetchOAuth2Token({
        config,
        grantType: 'authorization_code',
        clientSecret,
        code: consumed.code,
        codeVerifier: consumed.codeVerifier,
        redirectUri: consumed.redirectUri || config.redirectUri,
        resolveTemplate,
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
      await secretResolver.setOAuth2Tokens?.(scopeKind, scopeId, {
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken,
        expiresAt: tokenRes.expiresAt,
      });
      return {
        ok: true,
        hasAccessToken: true,
        hasRefreshToken: Boolean(tokenRes.refreshToken),
        hasStoredSecret: Boolean(clientSecret),
        tokenType: tokenRes.tokenType,
        scope: tokenRes.scope,
        expiresAt: tokenRes.expiresAt,
      };
    }

    case 'oauth2.clearToken': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      if (!scopeId) throw new Error('scopeId is required.');
      await bridge
        .hostCall('credentials', 'delete', {
          key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'access'),
        })
        .catch(() => undefined);
      await bridge
        .hostCall('credentials', 'delete', {
          key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'refresh'),
        })
        .catch(() => undefined);
      updateScopeOAuth2Meta(scopeKind, scopeId, {
        hasAccessToken: false,
        hasRefreshToken: false,
        expiresAt: undefined,
      });
      return { ok: true };
    }

    case 'env.setSecret': {
      const envId = String(input.envId ?? '').trim();
      const key = String(input.key ?? '').trim();
      const value = String(input.value ?? '');
      if (!envId || !key) {
        throw new Error('envId and key are required.');
      }
      if (value.trim()) {
        await secretResolver.setEnvSecret(envId, key, value);
      } else {
        await bridge.hostCall('credentials', 'delete', {
          key: envSecretCredentialKey(PROJECT_ID, envId, key),
        });
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }

    case 'env.deleteSecret': {
      const envId = String(input.envId ?? '').trim();
      const key = String(input.key ?? '').trim();
      if (!envId || !key) throw new Error('envId and key are required.');
      await bridge.hostCall('credentials', 'delete', {
        key: envSecretCredentialKey(PROJECT_ID, envId, key),
      });
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }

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

    case 'cookies.upsert': {
      const domain = normalizeCookieDomain(String(input.domain ?? ''));
      const name = String(input.name ?? '').trim();
      const value = String(input.value ?? '');
      const path = normalizeCookiePath(typeof input.path === 'string' ? input.path : '/');
      if (!domain || !name) {
        throw new Error('domain and name are required.');
      }
      const entry: CookieJarEntry = {
        id:
          typeof input.id === 'string' && input.id.trim()
            ? input.id.trim()
            : `ck:${domain}:${path}:${name}`,
        domain,
        hostOnly: input.hostOnly === true,
        path,
        name,
        value,
        ...(typeof input.expires === 'string' && input.expires.trim()
          ? { expires: input.expires.trim() }
          : {}),
        ...(input.httpOnly === true ? { httpOnly: true } : {}),
        ...(input.secure === true ? { secure: true } : {}),
        ...(typeof input.sameSite === 'string' && input.sameSite.trim()
          ? { sameSite: input.sameSite.trim() }
          : {}),
        enabled: input.enabled !== false,
        updatedAt: new Date().toISOString(),
      };
      workerState.cookies = applySetCookiesToJar(workerState.cookies, [{ entry, deleted: false }]);
      workerState.studioDb?.setMeta('cookieJar', workerState.cookies);
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }

    case 'cookies.delete': {
      const id = String(input.id ?? '').trim();
      if (id) {
        workerState.cookies = workerState.cookies.filter((c) => c.id !== id);
        workerState.studioDb?.setMeta('cookieJar', workerState.cookies);
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }

    case 'cookies.clear': {
      const domain = typeof input.domain === 'string' ? normalizeCookieDomain(input.domain) : '';
      workerState.cookies = domain
        ? workerState.cookies.filter((c) => normalizeCookieDomain(c.domain) !== domain)
        : [];
      workerState.studioDb?.setMeta('cookieJar', workerState.cookies);
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }

    default:
      throw new Error(`Unhandled auth/import RPC: ${method}`);
  }
}
