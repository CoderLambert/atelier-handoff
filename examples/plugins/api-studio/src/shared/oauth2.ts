/**
 * @file 提供 OAuth 2.0 通用纯函数（PKCE S256、授权链接构造、过期判断与回调码解析）。
 * @implementation 兼容 Client Credentials 与 Authorization Code + PKCE 流程，不依赖浏览器特定 API，供 Worker 与客户端共享使用。
 * @updated 2026-12-19T22:25:00-08:00
 */
import type { OAuth2AuthConfig } from './types.js';

export function base64UrlEncode(bytes: Uint8Array): string {
  let base64: string;
  if (typeof Buffer !== 'undefined') {
    base64 = Buffer.from(bytes).toString('base64');
  } else {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) {
      const byte = bytes[i];
      if (byte !== undefined) bin += String.fromCharCode(byte);
    }
    base64 = btoa(bin);
  }
  return base64.replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
}

export function isOAuth2TokenExpired(expiresAt?: string | null, skewSeconds = 30): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  if (!Number.isFinite(ts)) return false;
  return Date.now() >= ts - skewSeconds * 1000;
}

export function computeExpiresAtIso(expiresInSeconds?: number | string | null): string | undefined {
  const num = typeof expiresInSeconds === 'string' ? Number(expiresInSeconds) : expiresInSeconds;
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) return undefined;
  return new Date(Date.now() + Math.trunc(num) * 1000).toISOString();
}

export function buildOAuth2AuthorizeUrl(
  config: Pick<OAuth2AuthConfig, 'authUrl' | 'clientId' | 'scope' | 'redirectUri' | 'usePkce'>,
  params: {
    state: string;
    redirectUri: string;
    codeChallenge?: string;
  },
): string {
  const rawAuthUrl = (config.authUrl || '').trim();
  if (!rawAuthUrl) {
    throw new Error('OAuth 2.0 Authorization URL is required.');
  }
  const url = new URL(rawAuthUrl);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('OAuth 2.0 Authorization URL must use http:// or https:// protocol.');
  }
  url.searchParams.set('response_type', 'code');
  if (config.clientId.trim()) {
    url.searchParams.set('client_id', config.clientId.trim());
  }
  if (params.redirectUri.trim()) {
    url.searchParams.set('redirect_uri', params.redirectUri.trim());
  }
  if (config.scope?.trim()) {
    url.searchParams.set('scope', config.scope.trim());
  }
  url.searchParams.set('state', params.state);
  if (config.usePkce !== false && params.codeChallenge) {
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url.toString();
}

/**
 * Extracts `code` and optional `state` from either a raw authorization code string
 * or a full pasted redirect callback URL (e.g. `http://127.0.0.1:41234/callback?code=abc&state=xyz`).
 */
export function parseOAuth2CallbackInput(rawInput: string): {
  code: string;
  state?: string;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { code: '' };
  if (/^https?:\/\//iu.test(trimmed) || trimmed.includes('?')) {
    try {
      const parsed = new URL(
        trimmed.startsWith('http') ? trimmed : `http://localhost/${trimmed.replace(/^\/+/u, '')}`,
      );
      const error = parsed.searchParams.get('error') || undefined;
      const errorDesc = parsed.searchParams.get('error_description') || undefined;
      if (error) {
        return { code: '', error: errorDesc ? `${error}: ${errorDesc}` : error };
      }
      return {
        code: (parsed.searchParams.get('code') || '').trim(),
        state: (parsed.searchParams.get('state') || '').trim() || undefined,
      };
    } catch {
      /* treat as raw code */
    }
  }
  return { code: trimmed };
}

export function stripOAuth2Secrets(auth: OAuth2AuthConfig): OAuth2AuthConfig {
  return {
    ...auth,
    clientSecret: '',
    hasStoredSecret: Boolean(auth.hasStoredSecret || auth.clientSecret.trim()),
  };
}
