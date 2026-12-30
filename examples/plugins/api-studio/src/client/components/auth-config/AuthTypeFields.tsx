/**
 * @file 认证配置面板的非 OAuth 2.0 表单子组件（Inherit / Bearer / Basic / API Key）。
 * @implementation 按认证类型渲染继承提示横幅或对应输入表单，保持宿主 UI 原语与字段布局不变。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import { ShieldCheck } from 'lucide-react';
import type { ResolvedEffectiveAuth } from '../../../shared/inheritance.js';
import type { AuthConfig } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';

interface AuthTypeFieldsProps {
  auth: AuthConfig;
  inheritedResolution?: ResolvedEffectiveAuth | null;
  onChange: (next: AuthConfig) => void;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function AuthTypeFields({
  auth,
  inheritedResolution,
  onChange,
  ui,
  t,
}: AuthTypeFieldsProps): React.ReactElement | null {
  const { Input } = ui;

  if (auth.type === 'inherit') {
    return (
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
    );
  }

  if (auth.type === 'bearer') {
    return (
      <div className="as-field-row" style={{ maxWidth: 520 }}>
        <label className="as-field-label">{t('bearerToken')}</label>
        <Input
          type="text"
          className="as-mono"
          value={auth.token}
          placeholder={
            auth.hasStoredSecret ? '••• Stored securely (enter to replace)' : '{{accessToken}}'
          }
          spellCheck={false}
          onChange={(e) => onChange({ ...auth, token: e.target.value })}
        />
      </div>
    );
  }

  if (auth.type === 'basic') {
    return (
      <div className="as-auth-grid">
        <div className="as-field-row">
          <label className="as-field-label">{t('username')}</label>
          <Input
            type="text"
            value={auth.username}
            placeholder="{{username}}"
            spellCheck={false}
            onChange={(e) => onChange({ ...auth, username: e.target.value })}
          />
        </div>
        <div className="as-field-row">
          <label className="as-field-label">{t('password')}</label>
          <Input
            type="password"
            value={auth.password}
            placeholder={auth.hasStoredSecret ? '••• Stored securely' : '{{password}}'}
            onChange={(e) => onChange({ ...auth, password: e.target.value })}
          />
        </div>
      </div>
    );
  }

  if (auth.type === 'apikey') {
    return (
      <div className="as-auth-grid">
        <div className="as-field-row">
          <label className="as-field-label">{t('keyName')}</label>
          <Input
            type="text"
            value={auth.key}
            placeholder="X-API-Key"
            spellCheck={false}
            onChange={(e) => onChange({ ...auth, key: e.target.value })}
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
            onChange={(e) => onChange({ ...auth, value: e.target.value })}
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
    );
  }

  return null;
}
