/**
 * @file 可复用的认证配置面板（支持 Inherit / None / Bearer / Basic / API Key / OAuth 2.0）。
 * @implementation 同时服务于单接口 Auth 标签页与集合/目录默认继承弹窗，完整支持 OAuth 2.0 Client Credentials 与 Authorization Code + PKCE 本地回调/手动换码流程。
 * @updated 2026-12-19T22:35:00-08:00
 */
import React, { useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { CheckCircle2, Copy, ExternalLink, KeyRound, Loader2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import type { ResolvedEffectiveAuth } from '../../shared/inheritance.js';
import { isOAuth2TokenExpired } from '../../shared/oauth2.js';
import type { AuthConfig, OAuth2AuthConfig } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { StudioSelect } from './StudioSelect.js';

interface AuthConfigPanelProps {
  scopeKind: 'endpoint' | 'folder' | 'collection';
  scopeId: string;
  auth: AuthConfig;
  allowInherit?: boolean;
  inheritedResolution?: ResolvedEffectiveAuth | null;
  onChange: (next: AuthConfig) => void;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

function createDefaultOAuth2Config(): OAuth2AuthConfig {
  return {
    type: 'oauth2',
    grantType: 'client_credentials',
    tokenUrl: '',
    authUrl: '',
    clientId: '',
    clientSecret: '',
    scope: '',
    redirectUri: '',
    usePkce: true,
    tokenPrefix: 'Bearer',
  };
}

export function AuthConfigPanel({
  scopeKind,
  scopeId,
  auth,
  allowInherit = false,
  inheritedResolution,
  onChange,
  actions,
  sdk,
  ui,
  t,
}: AuthConfigPanelProps): React.ReactElement {
  const { Button, Input, Badge } = ui;
  const [busy, setBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [pkceSession, setPkceSession] = useState<{
    sessionId: string;
    authorizeUrl: string;
    redirectUri: string;
    listeningLocalhost: boolean;
  } | null>(null);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const authRef = useRef(auth);
  authRef.current = auth;
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  // Reset PKCE session if scope changes
  useEffect(() => {
    setPkceSession(null);
    setManualCodeInput('');
    setOauthError(null);
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, [scopeKind, scopeId]);

  const handleAuthTypeChange = (nextType: AuthConfig['type']) => {
    setOauthError(null);
    if (nextType === 'none') onChange({ type: 'none' });
    else if (nextType === 'inherit') onChange({ type: 'inherit' });
    else if (nextType === 'bearer') onChange({ type: 'bearer', token: '' });
    else if (nextType === 'basic') onChange({ type: 'basic', username: '', password: '' });
    else if (nextType === 'apikey') onChange({ type: 'apikey', key: 'X-API-Key', value: '', in: 'header' });
    else if (nextType === 'oauth2') onChange(createDefaultOAuth2Config());
  };

  const handleFetchToken = async (grantType: 'client_credentials' | 'refresh_token') => {
    if (auth.type !== 'oauth2') return;
    setBusy(true);
    setOauthError(null);
    try {
      const res = await actions.fetchOAuth2Token(scopeKind, scopeId, auth, grantType);
      onChange({
        ...auth,
        clientSecret: '',
        hasStoredSecret: res.hasStoredSecret,
        hasAccessToken: res.hasAccessToken,
        hasRefreshToken: res.hasRefreshToken,
        expiresAt: res.expiresAt,
      });
      sdk.ui.toast({ message: t('oauth2TokenActive'), tone: 'success', durationMs: 2200 });
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStartPkce = async () => {
    if (auth.type !== 'oauth2') return;
    setBusy(true);
    setOauthError(null);
    try {
      const session = await actions.startOAuth2Pkce(auth);
      setPkceSession(session);
      if (session.listeningLocalhost) {
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        let pollInFlight = false;
        pollTimerRef.current = setInterval(async () => {
          if (pollInFlight || !isMountedRef.current) return;
          pollInFlight = true;
          try {
            const st = await actions.pollOAuth2Pkce(session.sessionId);
            if (!isMountedRef.current) return;
            if (!st.found) {
              if (pollTimerRef.current) clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
              return;
            }
            if (st.error) {
              setOauthError(st.error);
              if (pollTimerRef.current) clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            } else if (st.completed && st.receivedCode) {
              if (pollTimerRef.current) clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
              await handleExchangeCode(session.sessionId, '');
            }
          } catch {
            /* ignore transient poll error */
          } finally {
            pollInFlight = false;
          }
        }, 1200);
      }
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExchangeCode = async (sessionId: string, codeOrUrl: string) => {
    const curAuth = authRef.current;
    if (curAuth.type !== 'oauth2') return;
    setBusy(true);
    setOauthError(null);
    try {
      const res = await actions.exchangeOAuth2Code(scopeKind, scopeId, sessionId, curAuth, codeOrUrl);
      if (!isMountedRef.current) return;
      setPkceSession(null);
      setManualCodeInput('');
      onChange({
        ...curAuth,
        clientSecret: '',
        hasStoredSecret: res.hasStoredSecret,
        hasAccessToken: res.hasAccessToken,
        hasRefreshToken: res.hasRefreshToken,
        expiresAt: res.expiresAt,
      });
      sdk.ui.toast({ message: t('oauth2TokenActive'), tone: 'success', durationMs: 2200 });
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClearToken = async () => {
    if (auth.type !== 'oauth2') return;
    setBusy(true);
    setOauthError(null);
    try {
      await actions.clearOAuth2Token(scopeKind, scopeId);
      onChange({
        ...auth,
        hasAccessToken: false,
        hasRefreshToken: false,
        expiresAt: undefined,
      });
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const tokenExpired = auth.type === 'oauth2' ? isOAuth2TokenExpired(auth.expiresAt, 30) : false;

  return (
    <div className="as-auth-panel">
      <div className="as-field-row" style={{ maxWidth: 320 }}>
        <label className="as-field-label" htmlFor={`as-auth-type-${scopeKind}-${scopeId}`}>
          {t('authType')}
        </label>
        <StudioSelect
          id={`as-auth-type-${scopeKind}-${scopeId}`}
          size="md"
          ariaLabel={t('authType')}
          value={auth.type}
          options={[
            ...(allowInherit ? [{ value: 'inherit', label: t('authInherit') }] : []),
            { value: 'none', label: t('authNone') },
            { value: 'bearer', label: t('authBearer') },
            { value: 'basic', label: t('authBasic') },
            { value: 'apikey', label: t('authApiKey') },
            { value: 'oauth2', label: t('authOAuth2') },
          ]}
          onChange={(val) => handleAuthTypeChange(val as AuthConfig['type'])}
        />
      </div>

      {auth.type === 'inherit' && (
        <div className="as-inherit-banner">
          <ShieldCheck size={14} aria-hidden="true" />
          <div>
            <strong>{t('authInheritSummary')}: </strong>
            {inheritedResolution && inheritedResolution.auth.type !== 'none' ? (
              <span>
                {inheritedResolution.auth.type.toUpperCase()} ·{' '}
                {inheritedResolution.source.kind === 'collection'
                  ? t('inheritedFromCollection')
                  : t('inheritedFromFolder')}{' '}
                ({inheritedResolution.source.name})
              </span>
            ) : (
              <span>{t('authInheritNone')}</span>
            )}
          </div>
        </div>
      )}

      {auth.type === 'bearer' && (
        <div className="as-field-row" style={{ maxWidth: 520 }}>
          <label className="as-field-label">{t('bearerToken')}</label>
          <Input
            type="text"
            className="as-mono"
            value={auth.token}
            placeholder={auth.hasStoredSecret ? '••• Stored securely (enter to replace)' : '{{accessToken}}'}
            spellCheck={false}
            onChange={(e) =>
              onChange({ ...auth, token: e.target.value })
            }
          />
        </div>
      )}

      {auth.type === 'basic' && (
        <div className="as-auth-grid">
          <div className="as-field-row">
            <label className="as-field-label">{t('username')}</label>
            <Input
              type="text"
              value={auth.username}
              placeholder="{{username}}"
              spellCheck={false}
              onChange={(e) =>
                onChange({ ...auth, username: e.target.value })
              }
            />
          </div>
          <div className="as-field-row">
            <label className="as-field-label">{t('password')}</label>
            <Input
              type="password"
              value={auth.password}
              placeholder={auth.hasStoredSecret ? '••• Stored securely' : '{{password}}'}
              onChange={(e) =>
                onChange({ ...auth, password: e.target.value })
              }
            />
          </div>
        </div>
      )}

      {auth.type === 'apikey' && (
        <div className="as-auth-grid">
          <div className="as-field-row">
            <label className="as-field-label">{t('keyName')}</label>
            <Input
              type="text"
              value={auth.key}
              placeholder="X-API-Key"
              spellCheck={false}
              onChange={(e) =>
                onChange({ ...auth, key: e.target.value })
              }
            />
          </div>
          <div className="as-field-row">
            <label className="as-field-label">{t('keyValue')}</label>
            <Input
              type="text"
              className="as-mono"
              value={auth.value}
              placeholder={auth.hasStoredSecret ? '••• Stored securely' : '{{apiKey}}'}
              spellCheck={false}
              onChange={(e) =>
                onChange({ ...auth, value: e.target.value })
              }
            />
          </div>
          <div className="as-field-row">
            <label className="as-field-label">{t('addTo')}</label>
            <StudioSelect
              size="md"
              className="as-cselect--block"
              ariaLabel="API Key location"
              value={auth.in}
              options={[
                { value: 'header', label: 'Header' },
                { value: 'query', label: 'Query Params' },
              ]}
              onChange={(val) => onChange({ ...auth, in: val as 'header' | 'query' })}
            />
          </div>
        </div>
      )}

      {auth.type === 'oauth2' && (
        <div className="as-oauth2-box">
          <div className="as-oauth2-status-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <KeyRound size={13} aria-hidden="true" />
              {auth.hasAccessToken ? (
                <Badge variant={tokenExpired ? 'secondary' : 'default'}>
                  <CheckCircle2 size={11} style={{ marginRight: 4 }} aria-hidden="true" />
                  {tokenExpired ? t('oauth2TokenExpired') : t('oauth2TokenActive')}
                </Badge>
              ) : (
                <Badge variant="outline">{t('oauth2TokenMissing')}</Badge>
              )}
              {auth.expiresAt && (
                <span className="as-muted-text as-tabular" style={{ fontSize: 11 }}>
                  Exp: {new Date(auth.expiresAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {auth.hasRefreshToken && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={busy || !auth.tokenUrl.trim()}
                  onClick={() => void handleFetchToken('refresh_token')}
                >
                  <RefreshCw size={11} aria-hidden="true" />
                  <span>{t('oauth2RefreshToken')}</span>
                </Button>
              )}
              {auth.hasAccessToken && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleClearToken()}
                >
                  <Trash2 size={11} aria-hidden="true" />
                  <span>{t('oauth2ClearToken')}</span>
                </Button>
              )}
            </div>
          </div>

          <div className="as-auth-grid">
            <div className="as-field-row">
              <label className="as-field-label">{t('oauth2GrantType')}</label>
              <StudioSelect
                size="md"
                className="as-cselect--block"
                ariaLabel="OAuth 2.0 Grant Type"
                value={auth.grantType}
                options={[
                  { value: 'client_credentials', label: t('oauth2GrantClientCredentials') },
                  { value: 'authorization_code', label: t('oauth2GrantAuthCode') },
                ]}
                onChange={(val) =>
                  onChange({
                    ...auth,
                    grantType: val as OAuth2AuthConfig['grantType'],
                  })
                }
              />
            </div>
            <div className="as-field-row">
              <label className="as-field-label">{t('oauth2TokenPrefix')}</label>
              <Input
                type="text"
                value={auth.tokenPrefix ?? 'Bearer'}
                placeholder="Bearer"
                spellCheck={false}
                onChange={(e) =>
                  onChange({ ...auth, tokenPrefix: e.target.value })
                }
              />
            </div>
            <div className="as-field-row" style={{ gridColumn: '1 / -1' }}>
              <label className="as-field-label">{t('oauth2TokenUrl')}</label>
              <Input
                type="text"
                className="as-mono"
                value={auth.tokenUrl}
                placeholder="https://auth.example.com/oauth/token"
                spellCheck={false}
                onChange={(e) =>
                  onChange({ ...auth, tokenUrl: e.target.value })
                }
              />
            </div>
            {auth.grantType === 'authorization_code' && (
              <>
                <div className="as-field-row" style={{ gridColumn: '1 / -1' }}>
                  <label className="as-field-label">{t('oauth2AuthUrl')}</label>
                  <Input
                    type="text"
                    className="as-mono"
                    value={auth.authUrl ?? ''}
                    placeholder="https://auth.example.com/oauth/authorize"
                    spellCheck={false}
                    onChange={(e) =>
                      onChange({ ...auth, authUrl: e.target.value })
                    }
                  />
                </div>
                <div className="as-field-row" style={{ gridColumn: '1 / -1' }}>
                  <label className="as-field-label">{t('oauth2RedirectUri')}</label>
                  <Input
                    type="text"
                    className="as-mono"
                    value={auth.redirectUri ?? ''}
                    placeholder="auto (http://127.0.0.1:<port>/oauth2/callback)"
                    spellCheck={false}
                    onChange={(e) =>
                      onChange({ ...auth, redirectUri: e.target.value })
                    }
                  />
                </div>
              </>
            )}
            <div className="as-field-row">
              <label className="as-field-label">{t('oauth2ClientId')}</label>
              <Input
                type="text"
                className="as-mono"
                value={auth.clientId}
                placeholder="{{clientId}}"
                spellCheck={false}
                onChange={(e) =>
                  onChange({ ...auth, clientId: e.target.value })
                }
              />
            </div>
            <div className="as-field-row">
              <label className="as-field-label">{t('oauth2ClientSecret')}</label>
              <Input
                type="password"
                value={auth.clientSecret}
                placeholder={auth.hasStoredSecret ? '••• Stored securely' : '{{clientSecret}}'}
                onChange={(e) =>
                  onChange({ ...auth, clientSecret: e.target.value })
                }
              />
            </div>
            <div className="as-field-row" style={{ gridColumn: '1 / -1' }}>
              <label className="as-field-label">{t('oauth2Scope')}</label>
              <Input
                type="text"
                className="as-mono"
                value={auth.scope ?? ''}
                placeholder="read:users write:orders"
                spellCheck={false}
                onChange={(e) =>
                  onChange({ ...auth, scope: e.target.value })
                }
              />
            </div>
          </div>

          <div className="as-oauth2-actions">
            {auth.grantType === 'client_credentials' ? (
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={busy || !auth.tokenUrl.trim()}
                onClick={() => void handleFetchToken('client_credentials')}
              >
                {busy ? <Loader2 size={12} className="as-spin" aria-hidden="true" /> : <KeyRound size={12} aria-hidden="true" />}
                <span>{t('oauth2FetchToken')}</span>
              </Button>
            ) : (
              <>
                <label className="as-check-inline">
                  <input
                    type="checkbox"
                    checked={auth.usePkce !== false}
                    onChange={(e) => onChange({ ...auth, usePkce: e.target.checked })}
                  />
                  <span>{t('oauth2UsePkce')}</span>
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={busy || !auth.authUrl?.trim() || !auth.tokenUrl.trim()}
                  onClick={() => void handleStartPkce()}
                >
                  {busy ? <Loader2 size={12} className="as-spin" aria-hidden="true" /> : <ExternalLink size={12} aria-hidden="true" />}
                  <span>{t('oauth2StartPkce')}</span>
                </Button>
              </>
            )}
          </div>

          {pkceSession && (
            <div className="as-pkce-box">
              <div className="as-muted-text" style={{ fontSize: 11 }}>
                {t('oauth2WaitingCallback')}
              </div>
              <div className="as-pkce-url-row">
                <Input
                  type="text"
                  readOnly
                  className="as-mono"
                  value={pkceSession.authorizeUrl}
                />
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(pkceSession.authorizeUrl).catch(() => undefined);
                    sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1600 });
                  }}
                >
                  <Copy size={11} aria-hidden="true" />
                  <span>{t('oauth2CopyAuthUrl')}</span>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      if (/^https?:\/\//iu.test(pkceSession.authorizeUrl)) window.open(pkceSession.authorizeUrl, '_blank', 'noopener,noreferrer');
                    }
                  }}
                >
                  <ExternalLink size={11} aria-hidden="true" />
                  <span>{t('oauth2OpenAuthUrl')}</span>
                </Button>
              </div>
              <div className="as-pkce-url-row">
                <Input
                  type="text"
                  className="as-mono"
                  value={manualCodeInput}
                  placeholder={t('oauth2PasteCodePlaceholder')}
                  spellCheck={false}
                  onChange={(e) => setManualCodeInput(e.target.value)}
                />
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  disabled={busy || !manualCodeInput.trim()}
                  onClick={() => void handleExchangeCode(pkceSession.sessionId, manualCodeInput)}
                >
                  <span>{t('oauth2ExchangeCode')}</span>
                </Button>
              </div>
            </div>
          )}

          {oauthError && <div className="as-error-banner">{oauthError}</div>}
        </div>
      )}
    </div>
  );
}
