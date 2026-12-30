/**
 * @file 可复用的认证配置面板（支持 Inherit / None / Bearer / Basic / API Key / OAuth 2.0）。
 * @implementation 编排 auth-config 子模块（AuthTypeFields、OAuth2Section 与 useOAuth2Actions），同时服务于单接口 Auth 标签页与集合/目录默认继承弹窗。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { ResolvedEffectiveAuth } from '../../shared/inheritance.js';
import type { AuthConfig } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController } from '../store.js';
import { AuthTypeFields } from './auth-config/AuthTypeFields.js';
import { OAuth2Section } from './auth-config/OAuth2Section.js';
import { createDefaultOAuth2Config, useOAuth2Actions } from './auth-config/useOAuth2Actions.js';
import { StudioSelect } from './StudioSelect.js';
import type { HostUiKit } from './ui-types.js';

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
  const {
    busy,
    oauthError,
    setOauthError,
    pkceSession,
    manualCodeInput,
    setManualCodeInput,
    handleFetchToken,
    handleStartPkce,
    handleExchangeCode,
    handleClearToken,
  } = useOAuth2Actions({
    scopeKind,
    scopeId,
    auth,
    onChange,
    actions,
    sdk,
    t,
  });

  const handleAuthTypeChange = (nextType: AuthConfig['type']) => {
    setOauthError(null);
    if (nextType === 'none') onChange({ type: 'none' });
    else if (nextType === 'inherit') onChange({ type: 'inherit' });
    else if (nextType === 'bearer') onChange({ type: 'bearer', token: '' });
    else if (nextType === 'basic') onChange({ type: 'basic', username: '', password: '' });
    else if (nextType === 'apikey')
      onChange({ type: 'apikey', key: 'X-API-Key', value: '', in: 'header' });
    else if (nextType === 'oauth2') onChange(createDefaultOAuth2Config());
  };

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

      <AuthTypeFields
        auth={auth}
        inheritedResolution={inheritedResolution}
        onChange={onChange}
        ui={ui}
        t={t}
      />

      {auth.type === 'oauth2' && (
        <OAuth2Section
          auth={auth}
          busy={busy}
          oauthError={oauthError}
          pkceSession={pkceSession}
          manualCodeInput={manualCodeInput}
          onManualCodeChange={setManualCodeInput}
          onChange={onChange}
          onFetchToken={handleFetchToken}
          onStartPkce={handleStartPkce}
          onExchangeCode={handleExchangeCode}
          onClearToken={handleClearToken}
          sdk={sdk}
          ui={ui}
          t={t}
        />
      )}
    </div>
  );
}
