/**
 * @file examples/plugins/api-studio/src/client/components/try-it/TryItAuthSection.tsx
 * @implementation 渲染 Try-It-Out 抽屉的精简鉴权配置区块（None / Bearer / API Key / Basic 及密文显隐切换）。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { ApiEndpoint, AuthConfig } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

interface TryItAuthSectionProps {
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  showSecret: boolean;
  onToggleSecret: () => void;
  onSetAuthType: (nextType: AuthConfig['type']) => void;
}

export function TryItAuthSection({
  ep,
  actions,
  ui,
  t,
  showSecret,
  onToggleSecret,
  onSetAuthType,
}: TryItAuthSectionProps): React.ReactElement {
  const { Input } = ui;

  return (
    <div className="as-tryit-section">
      <div className="as-tryit-sec-head">
        <span>{t('docAuthorization')}</span>
        <StudioSelect
          size="xs"
          ariaLabel={t('docAuthorization')}
          value={ep.auth.type}
          options={[
            { value: 'none', label: t('tryItAuthNone') },
            { value: 'bearer', label: 'Bearer' },
            { value: 'apikey', label: 'API Key' },
            { value: 'basic', label: 'Basic' },
          ]}
          onChange={(val) => onSetAuthType(val as AuthConfig['type'])}
        />
      </div>

      {ep.auth.type === 'bearer' && (
        <div className="as-tryit-auth-row">
          <Input
            type={showSecret ? 'text' : 'password'}
            value={ep.auth.token}
            placeholder={ep.auth.hasStoredSecret ? t('tryItStoredSecretPlaceholder') : 'Token'}
            className="h-7 flex-1 font-mono text-xs"
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: { type: 'bearer', token: e.target.value, hasStoredSecret: false },
              }))
            }
          />
          <HostTooltip content={t('tryItToggleSecret')}>
            <button
              type="button"
              className="as-icon-btn"
              style={{ height: 26, padding: '0 6px' }}
              onClick={onToggleSecret}
              aria-label={t('tryItToggleSecret')}
              aria-pressed={showSecret}
            >
              {showSecret ? (
                <EyeOff size={12} aria-hidden="true" />
              ) : (
                <Eye size={12} aria-hidden="true" />
              )}
            </button>
          </HostTooltip>
        </div>
      )}

      {ep.auth.type === 'apikey' && (
        <div className="as-tryit-auth-stack">
          <div className="as-tryit-auth-row">
            <Input
              value={ep.auth.key}
              placeholder={t('tryItKeyPlaceholder')}
              className="h-7 flex-1 font-mono text-xs"
              onChange={(e) =>
                actions.updateActiveEndpoint((cur) =>
                  cur.auth.type === 'apikey'
                    ? { ...cur, auth: { ...cur.auth, key: e.target.value } }
                    : cur,
                )
              }
            />
            <StudioSelect
              size="xs"
              ariaLabel={t('tryItApiKeyLocation')}
              value={ep.auth.in}
              options={[
                { value: 'header', label: 'Header' },
                { value: 'query', label: 'Query' },
              ]}
              onChange={(val) =>
                actions.updateActiveEndpoint((cur) =>
                  cur.auth.type === 'apikey'
                    ? { ...cur, auth: { ...cur.auth, in: val as 'header' | 'query' } }
                    : cur,
                )
              }
            />
          </div>
          <div className="as-tryit-auth-row">
            <Input
              type={showSecret ? 'text' : 'password'}
              value={ep.auth.value}
              placeholder={
                ep.auth.hasStoredSecret
                  ? t('tryItStoredSecretPlaceholder')
                  : t('tryItValuePlaceholder')
              }
              className="h-7 flex-1 font-mono text-xs"
              onChange={(e) =>
                actions.updateActiveEndpoint((cur) =>
                  cur.auth.type === 'apikey'
                    ? {
                        ...cur,
                        auth: {
                          ...cur.auth,
                          value: e.target.value,
                          hasStoredSecret: false,
                        },
                      }
                    : cur,
                )
              }
            />
            <HostTooltip content={t('tryItToggleSecret')}>
              <button
                type="button"
                className="as-icon-btn"
                style={{ height: 26, padding: '0 6px' }}
                onClick={onToggleSecret}
                aria-label={t('tryItToggleSecret')}
                aria-pressed={showSecret}
              >
                {showSecret ? (
                  <EyeOff size={12} aria-hidden="true" />
                ) : (
                  <Eye size={12} aria-hidden="true" />
                )}
              </button>
            </HostTooltip>
          </div>
        </div>
      )}

      {ep.auth.type === 'basic' && (
        <div className="as-tryit-auth-row">
          <Input
            value={ep.auth.username}
            placeholder={t('tryItUsernamePlaceholder')}
            className="h-7 flex-1 text-xs"
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) =>
                cur.auth.type === 'basic'
                  ? { ...cur, auth: { ...cur.auth, username: e.target.value } }
                  : cur,
              )
            }
          />
          <Input
            type={showSecret ? 'text' : 'password'}
            value={ep.auth.password}
            placeholder={
              ep.auth.hasStoredSecret
                ? t('tryItStoredSecretPlaceholder')
                : t('tryItPasswordPlaceholder')
            }
            className="h-7 flex-1 text-xs"
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) =>
                cur.auth.type === 'basic'
                  ? {
                      ...cur,
                      auth: {
                        ...cur.auth,
                        password: e.target.value,
                        hasStoredSecret: false,
                      },
                    }
                  : cur,
              )
            }
          />
          <HostTooltip content={t('tryItToggleSecret')}>
            <button
              type="button"
              className="as-icon-btn"
              style={{ height: 26, padding: '0 6px' }}
              onClick={onToggleSecret}
              aria-label={t('tryItToggleSecret')}
              aria-pressed={showSecret}
            >
              {showSecret ? (
                <EyeOff size={12} aria-hidden="true" />
              ) : (
                <Eye size={12} aria-hidden="true" />
              )}
            </button>
          </HostTooltip>
        </div>
      )}
    </div>
  );
}
