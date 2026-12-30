/**
 * @file OAuth 2.0 认证配置区块子组件。
 * @implementation 渲染 Token 状态栏、Client Credentials / Authorization Code + PKCE 参数表单、操作按钮及 PKCE 回调/手动换码面板。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { isOAuth2TokenExpired } from '../../../shared/oauth2.js';
import type { AuthConfig, OAuth2AuthConfig } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import type { PkceSessionState } from './useOAuth2Actions.js';

interface OAuth2SectionProps {
  auth: OAuth2AuthConfig;
  busy: boolean;
  oauthError: string | null;
  pkceSession: PkceSessionState | null;
  manualCodeInput: string;
  onManualCodeChange: (value: string) => void;
  onChange: (next: AuthConfig) => void;
  onFetchToken: (grantType: 'client_credentials' | 'refresh_token') => Promise<void>;
  onStartPkce: () => Promise<void>;
  onExchangeCode: (sessionId: string, codeOrUrl: string) => Promise<void>;
  onClearToken: () => Promise<void>;
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function OAuth2Section({
  auth,
  busy,
  oauthError,
  pkceSession,
  manualCodeInput,
  onManualCodeChange,
  onChange,
  onFetchToken,
  onStartPkce,
  onExchangeCode,
  onClearToken,
  sdk,
  ui,
  t,
}: OAuth2SectionProps): React.ReactElement {
  const { Button, Input, Badge } = ui;
  const tokenExpired = isOAuth2TokenExpired(auth.expiresAt, 30);

  return (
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
              onClick={() => void onFetchToken('refresh_token')}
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
              onClick={() => void onClearToken()}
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
            onChange={(e) => onChange({ ...auth, tokenPrefix: e.target.value })}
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
            onChange={(e) => onChange({ ...auth, tokenUrl: e.target.value })}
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
                onChange={(e) => onChange({ ...auth, authUrl: e.target.value })}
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
                onChange={(e) => onChange({ ...auth, redirectUri: e.target.value })}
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
            onChange={(e) => onChange({ ...auth, clientId: e.target.value })}
          />
        </div>
        <div className="as-field-row">
          <label className="as-field-label">{t('oauth2ClientSecret')}</label>
          <Input
            type="password"
            value={auth.clientSecret}
            placeholder={auth.hasStoredSecret ? '••• Stored securely' : '{{clientSecret}}'}
            onChange={(e) => onChange({ ...auth, clientSecret: e.target.value })}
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
            onChange={(e) => onChange({ ...auth, scope: e.target.value })}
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
            onClick={() => void onFetchToken('client_credentials')}
          >
            {busy ? (
              <Loader2 size={12} className="as-spin" aria-hidden="true" />
            ) : (
              <KeyRound size={12} aria-hidden="true" />
            )}
            <span>{t('oauth2FetchToken')}</span>
          </Button>
        ) : (
          <>
            <label className="as-check-inline">
              <ui.Checkbox
                checked={auth.usePkce !== false}
                onCheckedChange={(checked) => onChange({ ...auth, usePkce: checked })}
              />
              <span>{t('oauth2UsePkce')}</span>
            </label>
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={busy || !auth.authUrl?.trim() || !auth.tokenUrl.trim()}
              onClick={() => void onStartPkce()}
            >
              {busy ? (
                <Loader2 size={12} className="as-spin" aria-hidden="true" />
              ) : (
                <ExternalLink size={12} aria-hidden="true" />
              )}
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
            <Input type="text" readOnly className="as-mono" value={pkceSession.authorizeUrl} />
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                void (async () => {
                  await navigator.clipboard
                    ?.writeText(pkceSession.authorizeUrl)
                    .catch(() => undefined);
                  sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1600 });
                })();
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
                  if (/^https?:\/\//iu.test(pkceSession.authorizeUrl))
                    window.open(pkceSession.authorizeUrl, '_blank', 'noopener,noreferrer');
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
              onChange={(e) => onManualCodeChange(e.target.value)}
            />
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={busy || !manualCodeInput.trim()}
              onClick={() => void onExchangeCode(pkceSession.sessionId, manualCodeInput)}
            >
              <span>{t('oauth2ExchangeCode')}</span>
            </Button>
          </div>
        </div>
      )}

      {oauthError && <div className="as-error-banner">{oauthError}</div>}
    </div>
  );
}
