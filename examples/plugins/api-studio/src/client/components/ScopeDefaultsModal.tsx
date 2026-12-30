/**
 * @file 集合与目录级默认继承配置弹窗（Auth / 全局 Headers / Query Params / Cookies）。
 * @implementation 复用 AuthConfigPanel 与 ParamGrid，允许在集合或目录层级设置默认认证与公共参数，保存时自动剥离凭据并写入宿主加密凭据库。
 * @updated 2026-12-29T22:28:00-08:00
 */
import React, { useEffect, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { ShieldCheck, X } from 'lucide-react';
import type { AuthConfig, KeyValueRow, SharedRequestDefaults } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type {
  ApiStudioStoreController,
  ApiStudioStoreState,
  ScopeDefaultsTarget,
} from '../store.js';
import { AuthConfigPanel } from './AuthConfigPanel.js';
import { ParamGrid } from './ParamGrid.js';
import type { HostUiKit } from './ui-types.js';

interface ScopeDefaultsModalProps {
  store: ApiStudioStoreState;
  target: ScopeDefaultsTarget;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

type DefaultsTab = 'auth' | 'headers' | 'params' | 'cookies';

export function ScopeDefaultsModal({
  store,
  target,
  actions,
  sdk,
  ui,
  t,
}: ScopeDefaultsModalProps): React.ReactElement | null {
  const { Button } = ui;
  const col = store.collections.find((c) => c.id === target.collectionId) ?? null;
  const folder =
    col && target.kind === 'folder'
      ? (col.folders.find((f) => f.id === target.folderId) ?? null)
      : null;

  const initialDefaults: SharedRequestDefaults =
    target.kind === 'folder' ? (folder?.defaults ?? {}) : (col?.defaults ?? {});
  const activeEnv = store.environments.find((e) => e.id === store.activeEnvId) ?? null;

  const [tab, setTab] = useState<DefaultsTab>('auth');
  const [auth, setAuth] = useState<AuthConfig>(
    initialDefaults.auth ?? (target.kind === 'folder' ? { type: 'inherit' } : { type: 'none' }),
  );
  const [headers, setHeaders] = useState<KeyValueRow[]>(initialDefaults.headers ?? []);
  const [params, setParams] = useState<KeyValueRow[]>(initialDefaults.params ?? []);
  const [cookies, setCookies] = useState<KeyValueRow[]>(initialDefaults.cookies ?? []);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        actions.setActiveModal(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [actions]);

  if (!col) return null;
  if (target.kind === 'folder' && !folder) return null;
  const scopeId = target.kind === 'folder' && folder ? folder.id : col.id;
  const scopeName = target.kind === 'folder' && folder ? `${col.name} / ${folder.name}` : col.name;

  const handleSave = async () => {
    setSaving(true);
    try {
      await actions.saveScopeDefaults(target, {
        auth,
        headers,
        params,
        cookies,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="as-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={
        target.kind === 'folder' ? t('scopeDefaultsTitleFolder') : t('scopeDefaultsTitleCollection')
      }
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) actions.setActiveModal(null);
      }}
    >
      <div className="as-modal as-modal-lg">
        <div className="as-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <ShieldCheck size={15} aria-hidden="true" />
            <div style={{ minWidth: 0 }}>
              <h3 className="as-modal-title">
                {target.kind === 'folder'
                  ? t('scopeDefaultsTitleFolder')
                  : t('scopeDefaultsTitleCollection')}
              </h3>
              <div
                className="as-muted-text"
                style={{
                  fontSize: 11,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {scopeName}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="as-icon-btn"
            aria-label={t('close')}
            onClick={() => actions.setActiveModal(null)}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div
          className="as-modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <p className="as-muted-text" style={{ fontSize: 12, margin: 0 }}>
            {t('scopeDefaultsHint')}
          </p>

          <div
            className="as-subtabs"
            role="tablist"
            aria-label={
              target.kind === 'folder'
                ? t('scopeDefaultsTitleFolder')
                : t('scopeDefaultsTitleCollection')
            }
            onKeyDown={(e) => {
              const order = ['auth', 'headers', 'params', 'cookies'] as const;
              const idx = order.indexOf(tab);
              let nextIdx = -1;
              if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
              else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = order.length - 1;
              if (nextIdx >= 0) {
                const nextTab = order[nextIdx];
                if (!nextTab) return;
                e.preventDefault();
                setTab(nextTab);
                e.currentTarget
                  .querySelectorAll<HTMLButtonElement>('[role="tab"]')
                  [nextIdx]?.focus();
              }
            }}
          >
            {(
              [
                { id: 'auth', label: t('tabAuth') },
                {
                  id: 'headers',
                  label: `${t('tabHeaders')} (${headers.filter((r) => r.enabled && r.key.trim()).length})`,
                },
                {
                  id: 'params',
                  label: `${t('tabParams')} (${params.filter((r) => r.enabled && r.key.trim()).length})`,
                },
                {
                  id: 'cookies',
                  label: `${t('cookiesTab')} (${cookies.filter((r) => r.enabled && r.key.trim()).length})`,
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                tabIndex={tab === item.id ? 0 : -1}
                className={`as-subtab ${tab === item.id ? 'as-subtab-active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div style={{ minHeight: 220 }}>
            {tab === 'auth' && (
              <AuthConfigPanel
                scopeKind={target.kind}
                scopeId={scopeId}
                auth={auth}
                allowInherit={target.kind === 'folder'}
                onChange={setAuth}
                actions={actions}
                sdk={sdk}
                ui={ui}
                t={t}
              />
            )}
            {tab === 'headers' && (
              <ParamGrid
                ui={ui}
                mode="header"
                rows={headers}
                activeEnv={activeEnv}
                onChangeRows={setHeaders}
                t={t}
                ariaLabel={t('tabHeaders')}
              />
            )}
            {tab === 'params' && (
              <ParamGrid
                ui={ui}
                mode="query"
                rows={params}
                activeEnv={activeEnv}
                onChangeRows={setParams}
                t={t}
                ariaLabel={t('tabParams')}
              />
            )}
            {tab === 'cookies' && (
              <ParamGrid
                ui={ui}
                mode="header"
                rows={cookies}
                activeEnv={activeEnv}
                onChangeRows={setCookies}
                t={t}
                ariaLabel={t('cookiesTab')}
              />
            )}
          </div>
        </div>

        <div className="as-modal-footer">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => actions.setActiveModal(null)}
          >
            {t('cancel')}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {t('save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
