/**
 * @file 提供 HTTP 请求认证解析与请求头/查询参数注入逻辑。
 * @implementation 支持沿 endpoint -> folder -> collection 继承的有效 Auth 解析，覆盖 Bearer、Basic、API Key 与 OAuth 2.0（refresh_token / client_credentials）凭据注入。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { isOAuth2TokenExpired } from '../../shared/oauth2.js';
import type { ApiEndpoint, AuthConfig } from '../../shared/types.js';
import { fetchOAuth2Token } from '../oauth2-service.js';
import type { DnsLookupFn } from '../safe-http.js';
import type { SecretResolver } from './response-codec.js';

export interface InjectAuthParams {
  endpoint: ApiEndpoint;
  effectiveAuth: AuthConfig;
  authScopeKind: 'endpoint' | 'folder' | 'collection';
  authScopeId: string;
  headers: Record<string, string>;
  targetUrl: URL;
  secretValues: string[];
  secrets: SecretResolver;
  resolveStr: (input: string) => string;
  blockCloudMetadata: boolean;
  fetchImpl: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

export interface InjectAuthResult {
  ok: true;
  authApiKeyHeaderLower: string | null;
}

export interface InjectAuthError {
  ok: false;
  error: string;
}

export async function resolveAndInjectAuth(
  params: InjectAuthParams,
): Promise<InjectAuthResult | InjectAuthError> {
  const {
    endpoint,
    effectiveAuth,
    authScopeKind,
    authScopeId,
    headers,
    targetUrl,
    secretValues,
    secrets,
    resolveStr,
    blockCloudMetadata,
    fetchImpl,
    dnsLookup,
  } = params;

  let storedScopeSecret: string | null = null;
  let authApiKeyHeaderLower: string | null = null;

  if (
    effectiveAuth.type !== 'none' &&
    effectiveAuth.type !== 'inherit' &&
    effectiveAuth.hasStoredSecret
  ) {
    if (secrets.getScopedAuthSecret) {
      storedScopeSecret = await secrets.getScopedAuthSecret(authScopeKind, authScopeId);
    } else if (authScopeKind === 'endpoint' && secrets.getEndpointAuthSecret) {
      storedScopeSecret = await secrets.getEndpointAuthSecret(endpoint.id);
    }
  }

  if (effectiveAuth.type === 'bearer') {
    const rawToken = effectiveAuth.token.trim() || storedScopeSecret || '';
    const resolvedToken = rawToken ? resolveStr(rawToken) : '';
    if (resolvedToken) {
      secretValues.push(resolvedToken);
      headers.Authorization = resolvedToken.startsWith('Bearer ')
        ? resolvedToken
        : `Bearer ${resolvedToken}`;
    }
  } else if (effectiveAuth.type === 'basic') {
    const u = resolveStr(effectiveAuth.username);
    const rawPass = effectiveAuth.password || storedScopeSecret || '';
    const p = resolveStr(rawPass);
    if (p) secretValues.push(p);
    const encoded = Buffer.from(`${u}:${p}`, 'utf8').toString('base64');
    secretValues.push(encoded);
    headers.Authorization = `Basic ${encoded}`;
  } else if (effectiveAuth.type === 'apikey' && effectiveAuth.key.trim()) {
    const k = resolveStr(effectiveAuth.key.trim());
    const rawVal = effectiveAuth.value || storedScopeSecret || '';
    const v = resolveStr(rawVal);
    if (v) secretValues.push(v);
    if (effectiveAuth.in === 'query') {
      targetUrl.searchParams.set(k, v);
    } else {
      headers[k] = v;
      authApiKeyHeaderLower = k.trim().toLowerCase();
    }
  } else if (effectiveAuth.type === 'oauth2') {
    let accessToken = secrets.getOAuth2Token
      ? await secrets.getOAuth2Token(authScopeKind, authScopeId, 'access')
      : null;
    const expired = isOAuth2TokenExpired(effectiveAuth.expiresAt, 30);
    if ((!accessToken || expired) && effectiveAuth.tokenUrl.trim()) {
      const refreshToken = secrets.getOAuth2Token
        ? await secrets.getOAuth2Token(authScopeKind, authScopeId, 'refresh')
        : null;
      if (refreshToken) secretValues.push(refreshToken);
      const clientSecret = effectiveAuth.clientSecret.trim() || storedScopeSecret || '';
      if (clientSecret) secretValues.push(clientSecret);
      try {
        let fetched = null;
        if (refreshToken) {
          fetched = await fetchOAuth2Token({
            config: effectiveAuth,
            grantType: 'refresh_token',
            clientSecret,
            refreshToken,
            resolveTemplate: resolveStr,
            blockCloudMetadata,
            fetchImpl,
            dnsLookup,
          });
        } else if (effectiveAuth.grantType === 'client_credentials') {
          fetched = await fetchOAuth2Token({
            config: effectiveAuth,
            grantType: 'client_credentials',
            clientSecret,
            resolveTemplate: resolveStr,
            blockCloudMetadata,
            fetchImpl,
            dnsLookup,
          });
        }
        if (fetched?.accessToken) {
          accessToken = fetched.accessToken;
          if (secrets.setOAuth2Tokens) {
            await secrets.setOAuth2Tokens(authScopeKind, authScopeId, {
              accessToken: fetched.accessToken,
              refreshToken: fetched.refreshToken ?? refreshToken ?? undefined,
              expiresAt: fetched.expiresAt,
            });
          }
        }
      } catch (oauthErr) {
        return {
          ok: false,
          error:
            oauthErr instanceof Error ? oauthErr.message : 'OAuth 2.0 token acquisition failed.',
        };
      }
    }
    if (accessToken) {
      secretValues.push(accessToken);
      const prefix = (effectiveAuth.tokenPrefix || 'Bearer').trim();
      headers.Authorization = prefix ? `${prefix} ${accessToken}` : accessToken;
    }
  }

  return { ok: true, authApiKeyHeaderLower };
}
