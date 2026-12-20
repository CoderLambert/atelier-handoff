/**
 * @file 实现 Worker 侧 OAuth 2.0 令牌获取（Client Credentials / Authorization Code + PKCE / Refresh Token）与本地 127.0.0.1 临时回调监听。
 * @implementation 所有 Token 端点请求均经过 SSRF 与 DNS 安全校验，支持环境变量模板替换与 PKCE S256 防拦截，凭据仅由调用方写入宿主 AES-256-GCM 凭据库，绝不落盘明文。
 * @updated 2026-12-19T22:28:00-08:00
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  base64UrlEncode,
  buildOAuth2AuthorizeUrl,
  computeExpiresAtIso,
  parseOAuth2CallbackInput,
} from '../shared/oauth2.js';
import { redactSecretsInString } from '../shared/redaction.js';
import { isBlockedIpAddress, isIpLiteralHost, validateRequestUrlSafety } from '../shared/ssrf.js';
import type { OAuth2AuthConfig } from '../shared/types.js';
import type { DnsLookupFn } from './http-executor.js';

export interface OAuth2TokenResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  scope?: string;
  expiresAt?: string;
}

export interface FetchOAuth2TokenOptions {
  config: OAuth2AuthConfig;
  grantType: 'client_credentials' | 'authorization_code' | 'refresh_token';
  clientSecret?: string;
  code?: string;
  codeVerifier?: string;
  redirectUri?: string;
  refreshToken?: string;
  resolveTemplate?: (raw: string) => string;
  blockCloudMetadata?: boolean;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  timeoutMs?: number;
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64UrlEncode(randomBytes(32));
  const digest = createHash('sha256').update(codeVerifier).digest();
  const codeChallenge = base64UrlEncode(digest);
  return { codeVerifier, codeChallenge };
}

export function generateOAuthState(): string {
  return base64UrlEncode(randomBytes(18));
}

function safeStateEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

async function validateTokenEndpointSafety(
  rawUrl: string,
  blockCloudMetadata: boolean,
  dnsLookup?: DnsLookupFn,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const check = validateRequestUrlSafety(rawUrl, { blockCloudMetadata });
  if (!check.allowed || !check.parsed) {
    return { ok: false, error: check.reason || 'Invalid or blocked OAuth 2.0 token URL.' };
  }
  if (blockCloudMetadata && dnsLookup) {
    const hostname = check.parsed.hostname.trim().toLowerCase();
    if (hostname && hostname !== 'localhost' && !isIpLiteralHost(hostname)) {
      try {
        const records = await dnsLookup(hostname, { all: true });
        for (const rec of records) {
          if (isBlockedIpAddress(rec.address)) {
            return {
              ok: false,
              error: `Blocked SSRF OAuth token host "${check.parsed.hostname}" (resolved to ${rec.address}).`,
            };
          }
        }
      } catch {
        return {
          ok: false,
          error: `Blocked SSRF check: DNS resolution failed for OAuth host "${check.parsed.hostname}".`,
        };
      }
    }
  }
  return { ok: true, url: check.parsed.toString() };
}

export async function fetchOAuth2Token(
  options: FetchOAuth2TokenOptions,
): Promise<OAuth2TokenResponse> {
  const {
    config,
    grantType,
    resolveTemplate = (s) => s,
    blockCloudMetadata = true,
    fetchImpl = fetch,
    timeoutMs = 9_000,
  } = options;
  const dnsLookup =
    options.dnsLookup ?? (fetchImpl === fetch ? (dnsLookupDefault as DnsLookupFn) : undefined);

  const tokenUrlRaw = resolveTemplate(config.tokenUrl.trim());
  const safety = await validateTokenEndpointSafety(tokenUrlRaw, blockCloudMetadata, dnsLookup);
  if (!safety.ok) {
    throw new Error(safety.error);
  }

  const clientId = resolveTemplate(config.clientId.trim());
  const clientSecret = resolveTemplate((options.clientSecret ?? config.clientSecret ?? '').trim());
  const scope = config.scope ? resolveTemplate(config.scope.trim()) : '';

  const form = new URLSearchParams();
  form.set('grant_type', grantType);
  if (clientId) form.set('client_id', clientId);
  if (clientSecret) form.set('client_secret', clientSecret);
  if (scope) form.set('scope', scope);

  if (grantType === 'authorization_code') {
    const code = (options.code ?? '').trim();
    if (!code) throw new Error('Authorization code is required.');
    form.set('code', code);
    const redirectUri = resolveTemplate((options.redirectUri ?? config.redirectUri ?? '').trim());
    if (redirectUri) form.set('redirect_uri', redirectUri);
    if (options.codeVerifier) form.set('code_verifier', options.codeVerifier);
  } else if (grantType === 'refresh_token') {
    const rt = (options.refreshToken ?? '').trim();
    if (!rt) throw new Error('Refresh token is unavailable.');
    form.set('refresh_token', rt);
  }

  const res = await fetchImpl(safety.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
    redirect: 'manual',
    signal: AbortSignal.timeout(Math.max(1_000, Math.min(15_000, timeoutMs))),
  });

  if (res.status >= 300 && res.status < 400) {
    throw new Error(`OAuth 2.0 token endpoint returned HTTP ${res.status} redirect, which is blocked for security.`);
  }

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errCode = typeof json?.error === 'string' ? json.error : `HTTP ${res.status}`;
    const rawDesc =
      typeof json?.error_description === 'string'
        ? json.error_description
        : text.slice(0, 200);
    const secretsToScrub = [
      options.clientSecret,
      options.refreshToken,
      options.code,
      options.codeVerifier,
    ].filter((v): v is string => Boolean(v && v.trim()));
    const safeDesc = redactSecretsInString(rawDesc || res.statusText, secretsToScrub);
    throw new Error(`OAuth 2.0 token request failed (${errCode}): ${safeDesc}`);
  }

  const accessToken = typeof json?.access_token === 'string' ? json.access_token.trim() : '';
  if (!accessToken) {
    throw new Error('OAuth 2.0 token response did not include an access_token.');
  }

  return {
    accessToken,
    refreshToken:
      typeof json?.refresh_token === 'string' && json.refresh_token.trim()
        ? json.refresh_token.trim()
        : undefined,
    tokenType:
      typeof json?.token_type === 'string' && json.token_type.trim()
        ? json.token_type.trim()
        : config.tokenPrefix || 'Bearer',
    scope: typeof json?.scope === 'string' ? json.scope.trim() : undefined,
    expiresAt: computeExpiresAtIso(
      json?.expires_in as number | string | undefined,
    ),
  };
}

interface PkceSession {
  id: string;
  state: string;
  codeVerifier?: string;
  redirectUri: string;
  authorizeUrl: string;
  listeningLocalhost: boolean;
  receivedCode?: string;
  receivedState?: string;
  receivedError?: string;
  server?: http.Server;
  timer?: ReturnType<typeof setTimeout>;
  createdAt: number;
}

const PKCE_SESSION_TTL_MS = 180_000;

export interface PkceSessionManager {
  startSession(
    config: OAuth2AuthConfig,
    resolveTemplate?: (raw: string) => string,
  ): Promise<{
    sessionId: string;
    authorizeUrl: string;
    redirectUri: string;
    state: string;
    listeningLocalhost: boolean;
  }>;
  getSessionStatus(sessionId: string): {
    found: boolean;
    completed: boolean;
    receivedCode?: boolean;
    error?: string;
  };
  consumeSession(
    sessionId: string,
    manualInput?: string,
  ): {
    code: string;
    codeVerifier?: string;
    redirectUri: string;
  };
  disposeAll(): void;
}

function closeSession(session: PkceSession): void {
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }
  if (session.server) {
    try {
      session.server.close();
    } catch {
      /* ignore */
    }
    session.server = undefined;
  }
}

export function createPkceSessionManager(): PkceSessionManager {
  const sessions = new Map<string, PkceSession>();

  function pruneExpired(): void {
    const now = Date.now();
    for (const [id, s] of Array.from(sessions.entries())) {
      if (now - s.createdAt > PKCE_SESSION_TTL_MS) {
        closeSession(s);
        sessions.delete(id);
      }
    }
  }

  return {
    async startSession(config, resolveTemplate = (s) => s) {
      pruneExpired();
      const id = `pkce-${randomUUID().slice(0, 12)}`;
      const state = generateOAuthState();
      const usePkce = config.usePkce !== false;
      const pkce = usePkce ? generatePkcePair() : undefined;

      const resolvedAuthUrl = resolveTemplate((config.authUrl || '').trim());
      const resolvedClientId = resolveTemplate(config.clientId.trim());
      const resolvedScope = config.scope ? resolveTemplate(config.scope.trim()) : undefined;
      let redirectUri = resolveTemplate((config.redirectUri || '').trim());
      let server: http.Server | undefined;
      let listeningLocalhost = false;

      if (!redirectUri || redirectUri.toLowerCase() === 'auto') {
        server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
          const parsed = new URL(req.url || '/', 'http://127.0.0.1');
          if (parsed.pathname !== '/oauth2/callback') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
          }
          const code = parsed.searchParams.get('code') || '';
          const retState = parsed.searchParams.get('state') || '';
          const err = parsed.searchParams.get('error') || '';
          const errDesc = parsed.searchParams.get('error_description') || '';
          const sess = sessions.get(id);
          if (!sess || !safeStateEqual(retState, sess.state)) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              '<!doctype html><html><body style="font-family:system-ui;padding:32px;text-align:center">' +
                '<h3>Invalid OAuth state</h3><p>State mismatch detected; callback rejected.</p>' +
                '</body></html>',
            );
            return;
          }
          if (err) {
            sess.receivedError = errDesc ? `${err}: ${errDesc}` : err;
          } else if (code) {
            sess.receivedCode = code;
            sess.receivedState = retState;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            '<!doctype html><html><body style="font-family:system-ui;padding:32px;text-align:center">' +
              '<h3>Authorization received</h3><p>You can close this tab and return to Atelier API Studio.</p>' +
              '</body></html>',
          );
          closeSession(sess);
        });
        await new Promise<void>((resolve, reject) => {
          server!.once('error', reject);
          server!.listen(0, '127.0.0.1', () => {
            server!.off('error', reject);
            resolve();
          });
        });
        const addr = server.address() as AddressInfo;
        redirectUri = `http://127.0.0.1:${addr.port}/oauth2/callback`;
        listeningLocalhost = true;
      }

      let authorizeUrl: string;
      try {
        authorizeUrl = buildOAuth2AuthorizeUrl(
          {
            authUrl: resolvedAuthUrl,
            clientId: resolvedClientId,
            scope: resolvedScope,
            redirectUri,
            usePkce,
          },
          {
            state,
            redirectUri,
            codeChallenge: pkce?.codeChallenge,
          },
        );
      } catch (err) {
        if (server) {
          try { server.close(); } catch { /* ignore */ }
        }
        throw err;
      }

      const session: PkceSession = {
        id,
        state,
        codeVerifier: pkce?.codeVerifier,
        redirectUri,
        authorizeUrl,
        listeningLocalhost,
        server,
        createdAt: Date.now(),
      };
      session.timer = setTimeout(() => {
        closeSession(session);
        sessions.delete(id);
      }, PKCE_SESSION_TTL_MS);
      session.timer.unref?.();
      sessions.set(id, session);

      return {
        sessionId: id,
        authorizeUrl,
        redirectUri,
        state,
        listeningLocalhost,
      };
    },

    getSessionStatus(sessionId) {
      pruneExpired();
      const s = sessions.get(sessionId);
      if (!s) return { found: false, completed: false };
      return {
        found: true,
        completed: Boolean(s.receivedCode || s.receivedError),
        receivedCode: Boolean(s.receivedCode),
        ...(s.receivedError ? { error: s.receivedError } : {}),
      };
    },

    consumeSession(sessionId, manualInput) {
      pruneExpired();
      const s = sessions.get(sessionId);
      if (!s) {
        throw new Error('OAuth 2.0 authorization session expired or not found. Please restart authorization.');
      }

      let code = s.receivedCode || '';
      let retState = s.receivedState;
      let pastedUrlWithQuery = false;
      if (!code && manualInput?.trim()) {
        const trimmedManual = manualInput.trim();
        pastedUrlWithQuery = /^https?:\/\//iu.test(trimmedManual) || trimmedManual.includes('?');
        const parsed = parseOAuth2CallbackInput(trimmedManual);
        if (parsed.error) {
          closeSession(s);
          sessions.delete(sessionId);
          throw new Error(parsed.error);
        }
        code = parsed.code;
        retState = parsed.state;
      }
      if (!code) {
        if (s.receivedError) {
          const msg = s.receivedError;
          closeSession(s);
          sessions.delete(sessionId);
          throw new Error(msg);
        }
        throw new Error('Authorization code not received yet. Paste the code or callback URL.');
      }
      if ((pastedUrlWithQuery || retState !== undefined) && !safeStateEqual(retState || '', s.state)) {
        closeSession(s);
        sessions.delete(sessionId);
        throw new Error('OAuth 2.0 state mismatch or missing state (possible CSRF). Please restart authorization.');
      }

      const result = {
        code,
        codeVerifier: s.codeVerifier,
        redirectUri: s.redirectUri,
      };
      closeSession(s);
      sessions.delete(sessionId);
      return result;
    },

    disposeAll() {
      for (const s of sessions.values()) {
        closeSession(s);
      }
      sessions.clear();
    },
  };
}
