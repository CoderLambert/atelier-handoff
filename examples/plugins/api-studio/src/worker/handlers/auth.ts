/**
 * @file examples/plugins/api-studio/src/worker/handlers/auth.ts
 * @implementation 处理端点/作用域凭据、OAuth 2.0 令牌与 PKCE、环境变量密文及 Cookie Jar Worker RPC。
 * @updated 2026-12-26T10:15:00-06:00
 */

import {
  applySetCookiesToJar,
  normalizeCookieDomain,
  normalizeCookiePath,
} from '../../shared/cookie-jar.js';
import { type CookieJarEntry, type OAuth2AuthConfig } from '../../shared/types.js';
import {
  envSecretCredentialKey,
  oauth2TokenCredentialKey,
  scopedAuthSecretCredentialKey,
  type AuthScopeKind,
} from '../host-bridge.js';
import { fetchOAuth2Token } from '../oauth2-service.js';
import {
  buildEnvTemplateResolver,
  buildSafeSnapshot,
  endpointAuthCredentialKey,
  isTemplateExpr,
  secretResolver,
  updateScopeOAuth2Meta,
} from '../credentials.js';
import { PROJECT_ID, bridge, pkceSessions, workerState } from '../runtime-state.js';

export async function handleAuthRpc(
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
      throw new Error(`Unknown RPC method: ${method}`);
  }
}
