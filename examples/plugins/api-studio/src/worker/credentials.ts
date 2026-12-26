/**
 * @file examples/plugins/api-studio/src/worker/credentials.ts
 * @implementation API Studio Worker 凭据解析、Scoped Auth/OAuth2 元数据脱敏与安全快照构建。
 * @updated 2026-12-26
 */

import { randomUUID } from 'node:crypto';
import {
  type ApiCollection,
  type ApifoxConfig,
  type AuthConfig,
  type OAuth2AuthConfig,
  type SharedRequestDefaults,
  type WorkspaceBootstrapPayload,
  type WorkspaceSnapshot,
} from '../shared/types.js';
import { resolveTemplateString } from '../shared/template.js';
import {
  apifoxTokenCredentialKey,
  envSecretCredentialKey,
  oauth2TokenCredentialKey,
  scopedAuthSecretCredentialKey,
  type AuthScopeKind,
} from './host-bridge.js';
import { type SecretResolver } from './http-executor.js';
import {
  PROJECT_ID,
  bridge,
  findEndpointById,
  getCollectionIndexPayload,
  listAllCollectionSummaries,
  mockServer,
  persistMergedCollection,
  resolveActiveEnvironment,
  workerState,
} from './runtime-state.js';

export async function listCredentialKeys(): Promise<Set<string>> {
  try {
    const keys = await bridge.hostCall<string[]>('credentials', 'listKeys', {});
    return new Set(Array.isArray(keys) ? keys.filter((k) => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

export function endpointAuthCredentialKey(projectId: string, endpointId: string): string {
  return `epauth:${projectId}:${endpointId}`;
}

export const secretResolver: SecretResolver = {
  async getEnvSecret(envId: string, varKey: string): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: envSecretCredentialKey(PROJECT_ID, envId, varKey),
      });
      return typeof val === 'string' ? val : null;
    } catch {
      return null;
    }
  },
  async setEnvSecret(envId: string, varKey: string, value: string): Promise<void> {
    await bridge.hostCall('credentials', 'set', {
      key: envSecretCredentialKey(PROJECT_ID, envId, varKey),
      value,
    });
    const env = workerState.environments.find((e) => e.id === envId);
    if (env) {
      const existing = env.variables.find((v) => v.key === varKey);
      if (existing) {
        existing.secret = true;
        existing.value = '';
        existing.hasSecret = true;
      } else {
        env.variables.push({
          id: `var-${randomUUID().slice(0, 8)}`,
          key: varKey,
          value: '',
          secret: true,
          enabled: true,
          hasSecret: true,
        });
      }
      env.updatedAt = new Date().toISOString();
      workerState.studioDb?.replaceEnvironments(workerState.environments);
    }
  },
  async getEndpointAuthSecret(endpointId: string): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: endpointAuthCredentialKey(PROJECT_ID, endpointId),
      });
      return typeof val === 'string' ? val : null;
    } catch {
      return null;
    }
  },
  async getScopedAuthSecret(scopeKind: AuthScopeKind, scopeId: string): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
      });
      return typeof val === 'string' ? val : null;
    } catch {
      return null;
    }
  },
  async getOAuth2Token(
    scopeKind: AuthScopeKind,
    scopeId: string,
    tokenKind: 'access' | 'refresh',
  ): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, tokenKind),
      });
      return typeof val === 'string' && val.length > 0 ? val : null;
    } catch {
      return null;
    }
  },
  async setOAuth2Tokens(
    scopeKind: AuthScopeKind,
    scopeId: string,
    tokens: { accessToken: string; refreshToken?: string; expiresAt?: string },
  ): Promise<void> {
    await bridge.hostCall('credentials', 'set', {
      key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'access'),
      value: tokens.accessToken,
    });
    if (tokens.refreshToken) {
      await bridge.hostCall('credentials', 'set', {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'refresh'),
        value: tokens.refreshToken,
      });
    }
    updateScopeOAuth2Meta(scopeKind, scopeId, {
      hasAccessToken: true,
      ...(tokens.refreshToken ? { hasRefreshToken: true } : {}),
      ...(tokens.expiresAt ? { expiresAt: tokens.expiresAt } : {}),
    });
  },
};

export function updateScopeOAuth2Meta(
  scopeKind: AuthScopeKind,
  scopeId: string,
  meta: { hasAccessToken: boolean; hasRefreshToken?: boolean; expiresAt?: string },
): void {
  const now = new Date().toISOString();
  if (scopeKind === 'collection') {
    const col = workerState.collections.find((c) => c.id === scopeId);
    if (col?.defaults?.auth?.type === 'oauth2') {
      col.defaults = {
        ...col.defaults,
        auth: {
          ...col.defaults.auth,
          hasAccessToken: meta.hasAccessToken,
          ...(meta.hasRefreshToken !== undefined ? { hasRefreshToken: meta.hasRefreshToken } : {}),
          expiresAt: meta.expiresAt,
        },
      };
      col.updatedAt = now;
      workerState.studioDb?.updateCollectionMeta(col.id, {
        defaults: col.defaults,
        updatedAt: now,
      });
    }
  } else if (scopeKind === 'folder') {
    for (const col of workerState.collections) {
      const folder = col.folders.find((f) => f.id === scopeId);
      if (folder?.defaults?.auth?.type === 'oauth2') {
        folder.defaults = {
          ...folder.defaults,
          auth: {
            ...folder.defaults.auth,
            hasAccessToken: meta.hasAccessToken,
            ...(meta.hasRefreshToken !== undefined
              ? { hasRefreshToken: meta.hasRefreshToken }
              : {}),
            expiresAt: meta.expiresAt,
          },
        };
        col.updatedAt = now;
        workerState.studioDb?.replaceCollectionFolders(col.id, col.folders);
        break;
      }
    }
  } else {
    const found = findEndpointById(scopeId);
    if (found?.endpoint.auth.type === 'oauth2') {
      found.endpoint.auth = {
        ...found.endpoint.auth,
        hasAccessToken: meta.hasAccessToken,
        ...(meta.hasRefreshToken !== undefined ? { hasRefreshToken: meta.hasRefreshToken } : {}),
        expiresAt: meta.expiresAt,
      };
      found.endpoint.updatedAt = now;
      workerState.studioDb?.upsertEndpoint(found.collection.id, found.endpoint);
    }
  }
}

export function isTemplateExpr(value: string): boolean {
  return /\{\{[^}]+\}\}/u.test(value);
}

export async function sanitizeScopeDefaultsForPersistence(
  scopeKind: AuthScopeKind,
  scopeId: string,
  defaults: SharedRequestDefaults | undefined,
): Promise<SharedRequestDefaults | undefined> {
  if (!defaults?.auth) return defaults;
  const auth = defaults.auth;
  let secretValue = '';
  let safeAuth: AuthConfig = auth;
  if (auth.type === 'bearer' && auth.token?.trim() && !isTemplateExpr(auth.token.trim())) {
    secretValue = auth.token.trim();
    safeAuth = { ...auth, token: '', hasStoredSecret: true };
  } else if (
    auth.type === 'basic' &&
    auth.password?.trim() &&
    !isTemplateExpr(auth.password.trim())
  ) {
    secretValue = auth.password.trim();
    safeAuth = { ...auth, password: '', hasStoredSecret: true };
  } else if (auth.type === 'apikey' && auth.value?.trim() && !isTemplateExpr(auth.value.trim())) {
    secretValue = auth.value.trim();
    safeAuth = { ...auth, value: '', hasStoredSecret: true };
  } else if (
    auth.type === 'oauth2' &&
    auth.clientSecret?.trim() &&
    !isTemplateExpr(auth.clientSecret.trim())
  ) {
    secretValue = auth.clientSecret.trim();
    safeAuth = { ...auth, clientSecret: '', hasStoredSecret: true };
  }
  if (secretValue) {
    await bridge.hostCall('credentials', 'set', {
      key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
      value: secretValue,
    });
  }
  return { ...defaults, auth: safeAuth };
}

export async function buildEnvTemplateResolver(
  envId?: string | null,
): Promise<(raw: string) => string> {
  const env = resolveActiveEnvironment(envId ?? workerState.activeEnvId);
  const vars: Record<string, string> = {};
  if (env) {
    if (env.baseUrl) vars.baseUrl = env.baseUrl;
    for (const v of env.variables) {
      if (!v.enabled || !v.key.trim()) continue;
      if (v.secret) {
        const val = await secretResolver.getEnvSecret(env.id, v.key.trim());
        if (typeof val === 'string') vars[v.key.trim()] = val;
      } else {
        vars[v.key.trim()] = v.value;
      }
    }
  }
  return (raw: string) => resolveTemplateString(raw, { variables: vars });
}

export function upsertNonSecretEnvVar(envId: string, varKey: string, value: string): void {
  const env = workerState.environments.find((e) => e.id === envId);
  if (!env) return;
  const existing = env.variables.find((v) => v.key === varKey);
  if (existing) {
    existing.value = value;
    existing.secret = false;
  } else {
    env.variables.push({
      id: `var-${randomUUID().slice(0, 8)}`,
      key: varKey,
      value,
      secret: false,
      enabled: true,
    });
  }
  env.updatedAt = new Date().toISOString();
  workerState.studioDb?.replaceEnvironments(workerState.environments);
}

export async function buildBootstrapPayload(
  requestedCollectionId?: string | null,
): Promise<WorkspaceBootstrapPayload> {
  const summaries = listAllCollectionSummaries();
  const preferredId = requestedCollectionId ?? workerState.activeCollectionId;
  const resolvedActiveId =
    preferredId && summaries.some((c) => c.id === preferredId)
      ? preferredId
      : (summaries[0]?.id ?? null);
  workerState.activeCollectionId = resolvedActiveId;
  const credKeys = await listCredentialKeys();
  const safeEnvs = workerState.environments.map((env) => ({
    ...env,
    variables: env.variables.map((v) =>
      v.secret
        ? {
            ...v,
            value: '',
            hasSecret: credKeys.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key)),
          }
        : v,
    ),
  }));
  const safeApifox: ApifoxConfig = {
    ...workerState.apifoxConfig,
    hasToken: credKeys.has(apifoxTokenCredentialKey(PROJECT_ID)),
  };
  return {
    storageMode: workerState.studioDb ? 'sqlite' : 'memory',
    migratedFromKv: workerState.studioDb ? workerState.studioDb.hasMigratedFromKv() : false,
    collections: summaries,
    activeCollectionId: resolvedActiveId,
    activeCollectionIndex: resolvedActiveId ? getCollectionIndexPayload(resolvedActiveId) : null,
    environments: safeEnvs,
    activeEnvironmentId: workerState.activeEnvId,
    cookieJar: workerState.cookies,
    apifoxConfig: safeApifox,
    history: workerState.history,
    mock: mockServer.getState(),
  };
}

export async function buildSafeSnapshot(options?: {
  omitCollections?: boolean;
}): Promise<Omit<WorkspaceSnapshot, 'collections'> & { collections?: ApiCollection[] }> {
  const keySet = await listCredentialKeys();
  const safeEnvs = workerState.environments.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? '' : v.value,
      hasSecret: v.secret
        ? keySet.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key))
        : undefined,
    })),
  }));
  const hasApifoxToken = keySet.has(apifoxTokenCredentialKey(PROJECT_ID));
  workerState.apifoxConfig = { ...workerState.apifoxConfig, hasToken: hasApifoxToken };

  return {
    ...(options?.omitCollections ? {} : { collections: workerState.collections }),
    environments: safeEnvs,
    activeEnvId: workerState.activeEnvId,
    history: workerState.history,
    cookies: workerState.cookies,
    apifox: workerState.apifoxConfig,
    mock: mockServer.getState(),
    cliTools: workerState.cliTools,
  };
}
