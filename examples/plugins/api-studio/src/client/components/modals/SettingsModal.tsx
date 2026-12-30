/**
 * @file 渲染 API Studio 设置弹窗（界面语言与 Apifox Open API 同步配置）。
 * @implementation 管理语言切换及 Apifox Token（写入宿主加密库）、Project/Branch/Folder ID 保存与立即同步。
 * @updated 2026-12-27T05:25:00-06:00
 */
import React, { useEffect, useState } from 'react';
import { CloudDownload } from 'lucide-react';
import type { StudioLocale } from '../../i18n.js';
import { StudioSelect } from '../StudioSelect.js';
import type { StudioModalSharedProps } from './types.js';

export function SettingsModal({
  store,
  actions,
  sdk,
  ui,
  t,
  close,
  renderModalShell,
}: StudioModalSharedProps): React.ReactElement {
  const { Button, Input, Badge } = ui;
  const [apifoxBaseUrl, setApifoxBaseUrl] = useState(
    store.apifox.baseUrl || 'https://api.apifox.com',
  );
  const [apifoxProjectId, setApifoxProjectId] = useState(store.apifox.projectId || '');
  const [apifoxBranchId, setApifoxBranchId] = useState(store.apifox.branchId || '');
  const [apifoxFolderId, setApifoxFolderId] = useState(store.apifox.folderId || '');
  const [apifoxTokenInput, setApifoxTokenInput] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  useEffect(() => {
    setApifoxBaseUrl(store.apifox.baseUrl || 'https://api.apifox.com');
    setApifoxProjectId(store.apifox.projectId || '');
    setApifoxBranchId(store.apifox.branchId || '');
    setApifoxFolderId(store.apifox.folderId || '');
    setApifoxTokenInput('');
  }, [store.projectId, store.apifox]);

  return renderModalShell(
    t('settingsModalTitle'),
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 500 }}>{t('languageLabel')}</span>
        <StudioSelect
          size="sm"
          ariaLabel="Language"
          value={store.locale}
          options={[
            { value: 'zh', label: '中文' },
            { value: 'en', label: 'English' },
          ]}
          onChange={(val) => actions.setLocale(val as StudioLocale)}
        />
      </div>

      <div
        style={{
          padding: 10,
          borderRadius: 8,
          border: '1px solid var(--ui-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong>Apifox Open API Sync</strong>
          <Badge variant={store.apifox.hasToken ? 'default' : 'secondary'}>
            {store.apifox.hasToken ? 'Token Encrypted' : 'No Token'}
          </Badge>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 11 }}>{t('apifoxTokenLabel')}</span>
          <Input
            type="password"
            value={apifoxTokenInput}
            placeholder={store.apifox.hasToken ? '••• stored (leave empty to keep)' : 'APS-...'}
            className="h-8 font-mono text-xs"
            onChange={(e) => setApifoxTokenInput(e.target.value)}
          />
        </label>

        <div style={{ display: 'flex', gap: 6 }}>
          <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: 11 }}>{t('apifoxProjectId')}</span>
            <Input
              value={apifoxProjectId}
              placeholder="e.g. 1234567"
              className="h-8 font-mono text-xs"
              onChange={(e) => setApifoxProjectId(e.target.value)}
            />
          </label>
          <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: 11 }}>API Base URL</span>
            <Input
              value={apifoxBaseUrl}
              placeholder="https://api.apifox.com"
              className="h-8 font-mono text-xs"
              onChange={(e) => setApifoxBaseUrl(e.target.value)}
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: 11 }}>{t('apifoxBranchId')}</span>
            <Input
              value={apifoxBranchId}
              placeholder="Optional branchId"
              className="h-8 font-mono text-xs"
              onChange={(e) => setApifoxBranchId(e.target.value)}
            />
          </label>
          <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: 11 }}>{t('apifoxFolderId')}</span>
            <Input
              value={apifoxFolderId}
              placeholder="Optional folderId"
              className="h-8 font-mono text-xs"
              onChange={(e) => setApifoxFolderId(e.target.value)}
            />
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              void (async () => {
                await actions.saveApifoxConfig({
                  baseUrl: apifoxBaseUrl,
                  projectId: apifoxProjectId,
                  branchId: apifoxBranchId || undefined,
                  folderId: apifoxFolderId || undefined,
                  ...(apifoxTokenInput.trim() ? { token: apifoxTokenInput.trim() } : {}),
                });
                setApifoxTokenInput('');
                sdk.ui.toast({ message: 'Apifox configuration saved', tone: 'success' });
              })();
            }}
          >
            <span>{t('saveConfig')}</span>
          </Button>
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={syncBusy}
            onClick={() => {
              void (async () => {
                setSyncBusy(true);
                try {
                  if (apifoxTokenInput.trim() || apifoxProjectId !== store.apifox.projectId) {
                    await actions.saveApifoxConfig({
                      baseUrl: apifoxBaseUrl,
                      projectId: apifoxProjectId,
                      branchId: apifoxBranchId || undefined,
                      folderId: apifoxFolderId || undefined,
                      ...(apifoxTokenInput.trim() ? { token: apifoxTokenInput.trim() } : {}),
                    });
                    setApifoxTokenInput('');
                  }
                  const res = await actions.syncApifox();
                  sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
                  close();
                } catch (err) {
                  sdk.ui.toast({
                    message: err instanceof Error ? err.message : String(err),
                    tone: 'error',
                  });
                } finally {
                  setSyncBusy(false);
                }
              })();
            }}
          >
            <CloudDownload size={12} />
            <span>{t('syncNow')}</span>
          </Button>
        </div>
      </div>
    </>,
  );
}
