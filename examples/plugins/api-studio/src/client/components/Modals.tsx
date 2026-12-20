/**
 * @file 提供 API Studio 弹窗套件：环境变量与加密 Secret 管理、cURL/OpenAPI/Postman 导入、本地 Mock 与外部 CLI 终端桥接、以及 Apifox/语言设置。
 * @implementation 敏感变量与 Apifox Token 仅通过 Worker RPC 写入宿主 AES-256-GCM credentials 加密库；Mock 长驻模式与 Bruno/Apifox CLI 桥接复用 sdk.workbench.terminal.runInTab，失败支持一键 Ask AI 注入聊天框。
 * @updated 2026-12-19T07:32:00-08:00
 */
import { StudioSelect } from './StudioSelect.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudDownload,
  Copy,
  Download,
  Upload,
  Globe,
  Library,
  Lock,
  ShieldCheck,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  API_HUB_CATEGORIES,
  API_HUB_TEMPLATES,
  filterHubTemplates,
  serializeHubTemplateSpec,
  type ApiHubCategory,
  type ApiHubTemplate,
} from '../../shared/hub-templates.js';
import {
  buildCollectionDownloadFilename,
  buildEnvironmentDownloadFilename,
  exportCollectionAsHtmlDoc,
  exportCollectionAsOpenApiJson,
  exportCollectionAsPostmanJson,
  exportCollectionAsTsSdk,
  exportEnvironmentAsDotEnv,
  exportEnvironmentAsPostmanJson,
} from '../../shared/exporters.js';
import { parseEnvironmentImport } from '../../shared/importers.js';
import { shellQuote } from '../../shared/redaction.js';
import type { ApiEnvironment, EnvVariable } from '../../shared/types.js';
import type { StudioLocale, StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, ImportPreviewResult } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { CookieManagerModal } from './CookieManagerModal.js';
import { DatasetRunModal } from './DatasetRunModal.js';
import { LoadTestModal } from './LoadTestModal.js';
import { ScopeDefaultsModal } from './ScopeDefaultsModal.js';
import { SseModalContent } from './SseModal.js';
import { WebSocketModalContent } from './WebSocketModal.js';

interface ModalsProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function StudioModals({ store, actions, sdk, ui, t }: ModalsProps): React.ReactElement | null {
  const { Button, Input, Badge } = ui;
  const [importText, setImportText] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importUrlBusy, setImportUrlBusy] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null);
  const [diffFilter, setDiffFilter] = useState<'all' | 'added' | 'updated' | 'unchanged'>('all');
  const [selectedDiffKeys, setSelectedDiffKeys] = useState<Set<string>>(() => new Set());
  const [hubQuery, setHubQuery] = useState('');
  const [hubCategory, setHubCategory] = useState<ApiHubCategory>('all');
  const [hubImportingKey, setHubImportingKey] = useState<string | null>(null);
  const [hubOfficialError, setHubOfficialError] = useState<{
    template: ApiHubTemplate;
    message: string;
  } | null>(null);
  const [exportFormat, setExportFormat] = useState<'openapi' | 'postman' | 'html' | 'ts-sdk'>('openapi');
  const [exportCopied, setExportCopied] = useState(false);
  const exportCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewReqIdRef = useRef(0);
  const hubReqIdRef = useRef(0);

  // Environment modal local state
  const [selectedEnvId, setSelectedEnvId] = useState<string>(
    store.activeEnvId ?? store.environments[0]?.id ?? '',
  );
  const [newEnvName, setNewEnvName] = useState('');
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  const [envImportOpen, setEnvImportOpen] = useState(false);
  const [envImportText, setEnvImportText] = useState('');
  const [envImportBusy, setEnvImportBusy] = useState(false);

  // Mock modal local state
  const [mockPort, setMockPort] = useState('');
  const [scalarSpecPath, setScalarSpecPath] = useState('openapi.yaml');

  // Settings modal local state
  const [apifoxBaseUrl, setApifoxBaseUrl] = useState(store.apifox.baseUrl || 'https://api.apifox.com');
  const [apifoxProjectId, setApifoxProjectId] = useState(store.apifox.projectId || '');
  const [apifoxBranchId, setApifoxBranchId] = useState(store.apifox.branchId || '');
  const [apifoxFolderId, setApifoxFolderId] = useState(store.apifox.folderId || '');
  const [apifoxTokenInput, setApifoxTokenInput] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);


  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!store.activeModal) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
      return;
    }
    if (!previousFocusRef.current && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    modalRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        actions.setActiveModal(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [store.activeModal, actions]);

  useEffect(() => {
    if (!store.activeModal) return;
    if (store.activeModal === 'env') {
      setSelectedEnvId(store.activeEnvId ?? store.environments[0]?.id ?? '');
      setEnvImportOpen(false);
      setEnvImportText('');
      setEnvImportBusy(false);
      setSecretDrafts({});
    } else if (store.activeModal === 'settings') {
      setApifoxBaseUrl(store.apifox.baseUrl || 'https://api.apifox.com');
      setApifoxProjectId(store.apifox.projectId || '');
      setApifoxBranchId(store.apifox.branchId || '');
      setApifoxFolderId(store.apifox.folderId || '');
      setApifoxTokenInput('');
    }
  }, [store.activeModal, store.projectId, store.activeEnvId, store.environments, store.apifox]);

  useEffect(() => {
    if (store.activeModal === 'import-hub') {
      hubReqIdRef.current += 1;
      setHubQuery('');
      setHubCategory('all');
      setHubImportingKey(null);
      setHubOfficialError(null);
    } else if (store.activeModal === 'import-spec' || store.activeModal === 'import-curl') {
      hubReqIdRef.current += 1;
      previewReqIdRef.current += 1;
      setImportText('');
      setImportUrl('');
      setImportUrlBusy(false);
      setImportBusy(false);
      setImportPreview(null);
      setDiffFilter('all');
      setSelectedDiffKeys(new Set());
    } else if (!store.activeModal) {
      hubReqIdRef.current += 1;
      previewReqIdRef.current += 1;
    } else if (store.activeModal === 'export-collection') {
      if (exportCopyTimerRef.current) {
        clearTimeout(exportCopyTimerRef.current);
        exportCopyTimerRef.current = null;
      }
      setExportFormat('openapi');
      setExportCopied(false);
    }
  }, [store.activeModal, store.projectId, store.exportCollectionId]);

  useEffect(() => {
    return () => {
      if (exportCopyTimerRef.current) {
        clearTimeout(exportCopyTimerRef.current);
      }
    };
  }, []);

  const exportCollectionTarget = useMemo(
    () =>
      store.activeModal === 'export-collection' && store.exportCollectionId
        ? (store.collections.find((c) => c.id === store.exportCollectionId) ?? null)
        : null,
    [store.activeModal, store.exportCollectionId, store.collections],
  );

  const exportedCollectionJson = useMemo(() => {
    if (!exportCollectionTarget) return '';
    if (exportFormat === 'html') return exportCollectionAsHtmlDoc(exportCollectionTarget);
    if (exportFormat === 'ts-sdk') return exportCollectionAsTsSdk(exportCollectionTarget);
    return exportFormat === 'openapi'
      ? exportCollectionAsOpenApiJson(exportCollectionTarget)
      : exportCollectionAsPostmanJson(exportCollectionTarget);
  }, [exportCollectionTarget, exportFormat]);

  if (!store.activeModal) return null;

  if (store.activeModal === 'scope-defaults' && store.scopeDefaultsTarget) {
    return (
      <ScopeDefaultsModal
        store={store}
        target={store.scopeDefaultsTarget}
        actions={actions}
        sdk={sdk}
        ui={ui}
        t={t}
      />
    );
  }

  if (store.activeModal === 'run-dataset' && store.datasetRunTarget) {
    return (
      <DatasetRunModal
        target={store.datasetRunTarget}
        actions={actions}
        ui={ui}
        t={t}
        onClose={() => actions.setActiveModal(null)}
      />
    );
  }

  if (store.activeModal === 'load-test') {
    const activeTab = store.tabs.find((tab) => tab.tabId === store.activeTabId);
    if (!activeTab) return null;
    return (
      <LoadTestModal
        endpoint={activeTab.endpoint}
        actions={actions}
        ui={ui}
        t={t}
        onClose={() => actions.setActiveModal(null)}
      />
    );
  }

  if (store.activeModal === 'cookies') {
    return (
      <CookieManagerModal
        cookies={store.cookies}
        actions={actions}
        ui={ui}
        t={t}
        onClose={() => actions.setActiveModal(null)}
      />
    );
  }

  const close = () => actions.setActiveModal(null);

  const renderModalShell = (title: string, children: React.ReactNode, wide = false) => (
    <div className="as-modal-backdrop" onClick={close}>
      <div
        ref={modalRef}
        tabIndex={-1}
        className={wide ? 'as-modal as-modal--wide' : 'as-modal'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="as-modal-header">
          <span>{title}</span>
          <button type="button" className="as-icon-btn" onClick={close} aria-label={t('close')}>
            <X size={13} />
          </button>
        </div>
        <div className="as-modal-body">{children}</div>
      </div>
    </div>
  );

  /* ── 1. Environment & Encrypted Secrets Modal ── */
  if (store.activeModal === 'env') {
    const currentEnv =
      store.environments.find((e) => e.id === selectedEnvId) ?? store.environments[0] ?? null;

    const updateEnv = (envId: string, updater: (env: ApiEnvironment) => ApiEnvironment) => {
      const next = store.environments.map((e) => (e.id === envId ? updater(e) : e));
      void actions.saveEnvironments(next, store.activeEnvId);
    };

    const handleAddEnv = () => {
      const name = newEnvName.trim();
      if (!name) return;
      const env: ApiEnvironment = {
        id: `env-${Date.now().toString(36)}`,
        name,
        baseUrl: 'http://127.0.0.1:3000',
        variables: [
          {
            id: `var-base-${Date.now().toString(36)}`,
            key: 'baseUrl',
            value: 'http://127.0.0.1:3000',
            secret: false,
            enabled: true,
          },
        ],
        updatedAt: new Date().toISOString(),
      };
      setNewEnvName('');
      setSelectedEnvId(env.id);
      void actions.saveEnvironments([...store.environments, env], env.id);
    };

    const handleDuplicateEnv = () => {
      if (!currentEnv) return;
      const now = Date.now().toString(36);
      const copy: ApiEnvironment = {
        ...currentEnv,
        id: `env-${now}`,
        name: `${currentEnv.name} Copy`,
        variables: currentEnv.variables.map((v, idx) => ({
          ...v,
          id: `var-${now}-${idx}`,
          value: v.secret ? '' : v.value,
          hasSecret: false,
        })),
        updatedAt: new Date().toISOString(),
      };
      setSelectedEnvId(copy.id);
      void actions.saveEnvironments([...store.environments, copy], copy.id);
    };

    const handleDeleteEnv = async () => {
      if (!currentEnv || store.environments.length <= 1) return;
      for (const v of currentEnv.variables) {
        if (v.secret && v.key.trim()) {
          await actions.deleteEnvSecret(currentEnv.id, v.key.trim()).catch(() => undefined);
        }
      }
      const next = store.environments.filter((e) => e.id !== currentEnv.id);
      const nextActive =
        store.activeEnvId === currentEnv.id ? (next[0]?.id ?? null) : store.activeEnvId;
      setSelectedEnvId(next[0]?.id ?? '');
      await actions.saveEnvironments(next, nextActive);
    };

    const handleExportEnv = (format: 'dotenv' | 'postman') => {
      if (!currentEnv || typeof document === 'undefined' || typeof URL === 'undefined') return;
      const content =
        format === 'dotenv'
          ? exportEnvironmentAsDotEnv(currentEnv)
          : exportEnvironmentAsPostmanJson(currentEnv);
      const filename = buildEnvironmentDownloadFilename(currentEnv.name, format);
      const mime =
        format === 'dotenv' ? 'text/plain;charset=utf-8' : 'application/json;charset=utf-8';
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      sdk.ui.toast({ message: `${t('envExported')} (${filename})`, tone: 'success', durationMs: 2200 });
    };

    const handleImportEnvMerge = async () => {
      if (!currentEnv || !envImportText.trim() || envImportBusy) return;
      setEnvImportBusy(true);
      try {
        const parsed = parseEnvironmentImport(envImportText);
        const now = Date.now().toString(36);
        const existingByKey = new Map(
          currentEnv.variables.map((v) => [v.key.trim().toLowerCase(), v]),
        );
        const mergedVars: EnvVariable[] = [...currentEnv.variables];
        const secretsToStore: Array<{ key: string; value: string }> = [];

        parsed.variables.forEach((incoming, idx) => {
          const normKey = incoming.key.trim().toLowerCase();
          const prev = existingByKey.get(normKey);
          const isSecret = incoming.secret || Boolean(prev?.secret);
          if (isSecret && incoming.value) {
            secretsToStore.push({ key: incoming.key, value: incoming.value });
          }
          if (prev) {
            const targetIdx = mergedVars.findIndex((v) => v.id === prev.id);
            if (targetIdx >= 0) {
              mergedVars[targetIdx] = {
                ...prev,
                key: incoming.key,
                value: isSecret ? '' : incoming.value,
                secret: isSecret,
                hasSecret: isSecret ? Boolean(incoming.value) || prev.hasSecret : false,
                enabled: incoming.enabled,
              };
            }
          } else {
            const created: EnvVariable = {
              id: `var-imp-${now}-${idx}`,
              key: incoming.key,
              value: isSecret ? '' : incoming.value,
              secret: isSecret,
              hasSecret: isSecret ? Boolean(incoming.value) : false,
              enabled: incoming.enabled,
            };
            mergedVars.push(created);
            existingByKey.set(normKey, created);
          }
        });

        const nextEnvs = store.environments.map((e) =>
          e.id === currentEnv.id
            ? { ...e, variables: mergedVars, updatedAt: new Date().toISOString() }
            : e,
        );
        await actions.saveEnvironments(nextEnvs, store.activeEnvId);
        for (const sec of secretsToStore) {
          await actions.setEnvSecret(currentEnv.id, sec.key, sec.value);
        }

        setEnvImportText('');
        setEnvImportOpen(false);
        sdk.ui.toast({
          message: `${t('envImportSuccess')} (${parsed.variables.length})`,
          tone: 'success',
          durationMs: 2400,
        });
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: 'error',
        });
      } finally {
        setEnvImportBusy(false);
      }
    };

    return renderModalShell(
      t('envModalTitle'),
      <>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {store.environments.map((env) => (
            <button
              key={env.id}
              type="button"
              className="as-icon-btn"
              data-active={currentEnv?.id === env.id}
              onClick={() => setSelectedEnvId(env.id)}
            >
              <span>{env.name}</span>
            </button>
          ))}
          <Input
            value={newEnvName}
            placeholder={t('envNamePlaceholder')}
            spellCheck={false}
            className="h-7 w-32 text-xs"
            onChange={(e) => setNewEnvName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddEnv();
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={!newEnvName.trim()}
            onClick={handleAddEnv}
          >
            <Plus size={11} aria-hidden="true" />
            <span>{t('addEnv')}</span>
          </Button>
        </div>

        {currentEnv && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="as-env-toolbar">
              <div className="as-env-toolbar-group">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setEnvImportOpen((prev) => !prev)}
                >
                  <Upload size={11} aria-hidden="true" />
                  <span>{t('envImportToggle')}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => handleExportEnv('dotenv')}
                >
                  <Download size={11} aria-hidden="true" />
                  <span>{t('envExportDotEnv')}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => handleExportEnv('postman')}
                >
                  <Download size={11} aria-hidden="true" />
                  <span>{t('envExportPostman')}</span>
                </Button>
              </div>
              <div className="as-env-toolbar-group">
                <Button type="button" variant="outline" size="xs" onClick={handleDuplicateEnv}>
                  <Copy size={11} aria-hidden="true" />
                  <span>{t('envDuplicate')}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={store.environments.length <= 1}
                  onClick={() => void handleDeleteEnv()}
                >
                  <Trash2 size={11} aria-hidden="true" />
                  <span>{t('envDelete')}</span>
                </Button>
              </div>
            </div>

            {envImportOpen && (
              <div className="as-env-import-box">
                <textarea
                  className="as-textarea"
                  rows={5}
                  spellCheck={false}
                  value={envImportText}
                  placeholder={t('envImportPlaceholder')}
                  onChange={(e) => setEnvImportText(e.target.value)}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setEnvImportOpen(false);
                      setEnvImportText('');
                    }}
                  >
                    {t('close')}
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="xs"
                    disabled={envImportBusy || !envImportText.trim()}
                    onClick={() => void handleImportEnvMerge()}
                  >
                    {t('envImportApply')}
                  </Button>
                </div>
              </div>
            )}

            <div className="as-kv-grid">
              {currentEnv.variables.map((v: EnvVariable) => {
                const draftKey = `${currentEnv.id}:${v.id}`;
                return (
                  <div key={v.id} className="as-kv-row">
                    <input
                      type="checkbox"
                      checked={v.enabled}
                      aria-label={`Enable ${v.key || 'variable'}`}
                      onChange={(e) =>
                        updateEnv(currentEnv.id, (env) => ({
                          ...env,
                          variables: env.variables.map((row) =>
                            row.id === v.id ? { ...row, enabled: e.target.checked } : row,
                          ),
                        }))
                      }
                    />
                    <Input
                      value={v.key}
                      placeholder="KEY"
                      spellCheck={false}
                      className="h-7 w-32 font-mono text-xs"
                      onChange={(e) =>
                        updateEnv(currentEnv.id, (env) => ({
                          ...env,
                          variables: env.variables.map((row) =>
                            row.id === v.id ? { ...row, key: e.target.value } : row,
                          ),
                        }))
                      }
                    />
                    {v.secret ? (
                      <>
                        <Input
                          type="password"
                          value={secretDrafts[draftKey] ?? ''}
                          placeholder={
                            v.hasSecret
                              ? t('envSecretStoredPlaceholder')
                              : t('envSecretEnterPlaceholder')
                          }
                          className="h-7 flex-1 font-mono text-xs"
                          onChange={(e) =>
                            setSecretDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                          }
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={!v.key.trim() || !(secretDrafts[draftKey] ?? '').trim()}
                          onClick={async () => {
                            const val = secretDrafts[draftKey] ?? '';
                            if (!v.key.trim() || !val.trim()) return;
                            await actions.setEnvSecret(currentEnv.id, v.key.trim(), val);
                            setSecretDrafts((prev) => ({ ...prev, [draftKey]: '' }));
                            sdk.ui.toast({
                              message: `Encrypted secret "${v.key}" saved`,
                              tone: 'success',
                              durationMs: 2000,
                            });
                          }}
                        >
                          <Lock size={11} aria-hidden="true" />
                          <span>{t('envSaveSecret')}</span>
                        </Button>
                      </>
                    ) : (
                      <Input
                        value={v.value}
                        placeholder="Value"
                        spellCheck={false}
                        className="h-7 flex-1 font-mono text-xs"
                        onChange={(e) =>
                          updateEnv(currentEnv.id, (env) => ({
                            ...env,
                            variables: env.variables.map((row) =>
                              row.id === v.id ? { ...row, value: e.target.value } : row,
                            ),
                          }))
                        }
                      />
                    )}
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5 }}>
                      <input
                        type="checkbox"
                        checked={v.secret}
                        onChange={(e) =>
                          updateEnv(currentEnv.id, (env) => ({
                            ...env,
                            variables: env.variables.map((row) =>
                              row.id === v.id
                                ? { ...row, secret: e.target.checked, value: e.target.checked ? '' : row.value }
                                : row,
                            ),
                          }))
                        }
                      />
                      <span>{t('envSecretLabel')}</span>
                    </label>
                    <button
                      type="button"
                      className="as-icon-btn"
                      aria-label={`Delete ${v.key || 'variable'}`}
                      onClick={() => {
                        if (v.secret && v.key.trim()) {
                          void actions.deleteEnvSecret(currentEnv.id, v.key.trim());
                        }
                        updateEnv(currentEnv.id, (env) => ({
                          ...env,
                          variables: env.variables.filter((row) => row.id !== v.id),
                        }));
                      }}
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  updateEnv(currentEnv.id, (env) => ({
                    ...env,
                    variables: [
                      ...env.variables,
                      {
                        id: `var-${Date.now().toString(36)}`,
                        key: '',
                        value: '',
                        secret: false,
                        enabled: true,
                      },
                    ],
                  }))
                }
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('addVar')}</span>
              </Button>
            </div>
          </div>
        )}
      </>,
      true,
    );
  }

  /* ── 2. Import Modal (cURL / OpenAPI / Swagger / Postman + Pre-Merge Diff Preview) ── */
  if (store.activeModal === 'import-curl' || store.activeModal === 'import-spec') {
    const isCurl = store.activeModal === 'import-curl';

    const openDiffPreview = (preview: ImportPreviewResult) => {
      const changedKeys = preview.diff.items
        .filter((it) => it.status !== 'unchanged')
        .map((it) => it.key);
      setImportPreview(preview);
      setDiffFilter('all');
      setSelectedDiffKeys(new Set(changedKeys));
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setImportText(reader.result);
        }
      };
      reader.readAsText(file);
    };

    const handleImportOrPreview = async () => {
      if (!importText.trim() || importBusy || importUrlBusy) return;
      const reqId = ++previewReqIdRef.current;
      setImportBusy(true);
      try {
        if (isCurl) {
          const res = await actions.importRawText(importText, 'curl');
          if (reqId !== previewReqIdRef.current) return;
          sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
          setImportText('');
          close();
          return;
        }
        const preview = await actions.previewImportRawText(importText, 'spec-import');
        if (reqId !== previewReqIdRef.current) return;
        openDiffPreview(preview);
      } catch (err) {
        if (reqId !== previewReqIdRef.current) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: 'error',
        });
      } finally {
        if (reqId === previewReqIdRef.current) {
          setImportBusy(false);
        }
      }
    };

    const handleFetchUrlPreview = async () => {
      const trimmed = importUrl.trim();
      if (!trimmed || importUrlBusy || importBusy) return;
      const reqId = ++previewReqIdRef.current;
      setImportUrlBusy(true);
      try {
        const preview = await actions.previewImportFromUrl(trimmed);
        if (reqId !== previewReqIdRef.current) return;
        openDiffPreview(preview);
      } catch (err) {
        if (reqId !== previewReqIdRef.current) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: 'error',
        });
      } finally {
        if (reqId === previewReqIdRef.current) {
          setImportUrlBusy(false);
        }
      }
    };

    const handleConfirmMerge = async () => {
      if (!importPreview || selectedDiffKeys.size === 0 || importBusy) return;
      setImportBusy(true);
      try {
        const res = await actions.importRawText(
          importPreview.content,
          importPreview.origin,
          Array.from(selectedDiffKeys),
        );
        sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
        setImportPreview(null);
        setImportUrl('');
        setImportText('');
        close();
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: 'error',
        });
      } finally {
        setImportBusy(false);
      }
    };

    if (!isCurl && importPreview) {
      const { diff } = importPreview;
      const filterTabs: Array<{
        id: 'all' | 'added' | 'updated' | 'unchanged';
        label: string;
        count: number;
      }> = [
        { id: 'all', label: t('diffFilterAll'), count: diff.items.length },
        { id: 'added', label: t('diffFilterAdded'), count: diff.added },
        { id: 'updated', label: t('diffFilterUpdated'), count: diff.updated },
        { id: 'unchanged', label: t('diffFilterUnchanged'), count: diff.unchanged },
      ];

      const visibleItems =
        diffFilter === 'all'
          ? diff.items
          : diff.items.filter((item) => item.status === diffFilter);

      const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % filterTabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + filterTabs.length) % filterTabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = filterTabs.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          setDiffFilter(filterTabs[nextIdx]!.id);
          const container = e.currentTarget.parentElement;
          const nextBtn = container?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIdx];
          nextBtn?.focus();
        }
      };

      const toggleDiffKey = (key: string) => {
        setSelectedDiffKeys((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      };

      const selectVisible = () => {
        setSelectedDiffKeys((prev) => {
          const next = new Set(prev);
          for (const it of visibleItems) next.add(it.key);
          return next;
        });
      };

      const clearVisible = () => {
        setSelectedDiffKeys((prev) => {
          const next = new Set(prev);
          for (const it of visibleItems) next.delete(it.key);
          return next;
        });
      };

      const statusLabel = (status: 'added' | 'updated' | 'unchanged') => {
        if (status === 'added') return t('diffStatusAdded');
        if (status === 'updated') return t('diffStatusUpdated');
        return t('diffStatusUnchanged');
      };

      return renderModalShell(
        t('diffPreviewTitle'),
        <>
          <div className="as-diff-banner">
            <div className="as-diff-banner-target">
              <span className="as-diff-banner-label">
                {diff.existingCollectionId ? t('diffMergeInto') : t('diffNewCollection')}:
              </span>
              <strong className="as-diff-banner-name">
                {diff.existingCollectionName ?? diff.collectionName}
              </strong>
              {diff.preservedManual > 0 && (
                <span className="as-diff-preserved as-tabular">
                  {t('diffPreservedManual')}: {diff.preservedManual}
                </span>
              )}
            </div>
            <div className="as-diff-counters as-tabular">
              <span className="as-diff-pill as-diff-pill--added">+{diff.added}</span>
              <span className="as-diff-pill as-diff-pill--updated">~{diff.updated}</span>
              <span className="as-diff-pill as-diff-pill--unchanged">={diff.unchanged}</span>
            </div>
          </div>

          {diff.existingCollectionId && diff.added === 0 && diff.updated === 0 && (
            <div className="as-diff-notice">{t('diffNoChangesNotice')}</div>
          )}

          <div className="as-diff-toolbar">
            <div className="as-diff-tabs" role="tablist" aria-label={t('diffPreviewTitle')}>
              {filterTabs.map((tab, idx) => {
                const active = diffFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`as-diff-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls="as-diff-panel"
                    tabIndex={active ? 0 : -1}
                    className="as-diff-tab"
                    data-active={active ? 'true' : 'false'}
                    onClick={() => setDiffFilter(tab.id)}
                    onKeyDown={(e) => handleFilterKeyDown(e, idx)}
                  >
                    <span>{tab.label}</span>
                    <span className="as-diff-tab-count as-tabular">{tab.count}</span>
                  </button>
                );
              })}
            </div>
            <div className="as-diff-select-actions">
              <span className="as-diff-selected-count as-tabular">
                {diffFilter === 'all'
                  ? `${selectedDiffKeys.size}/${diff.items.length}`
                  : `${visibleItems.filter((it) => selectedDiffKeys.has(it.key)).length}/${visibleItems.length}`}
              </span>
              <Button type="button" variant="outline" size="xs" onClick={selectVisible}>
                {t('diffSelectAll')}
              </Button>
              <Button type="button" variant="outline" size="xs" onClick={clearVisible}>
                {t('diffDeselectAll')}
              </Button>
            </div>
          </div>

          <div
            id="as-diff-panel"
            role="tabpanel"
            aria-labelledby={`as-diff-tab-${diffFilter}`}
            className="as-diff-list"
          >
            {visibleItems.length === 0 ? (
              <div className="as-diff-empty">{t('diffEmptyFilter')}</div>
            ) : (
              visibleItems.map((item) => {
                const checked = selectedDiffKeys.has(item.key);
                return (
                  <label
                    key={`${item.key}::${item.incomingId}`}
                    className="as-diff-row"
                    data-status={item.status}
                    data-checked={checked ? 'true' : 'false'}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDiffKey(item.key)}
                    />
                    <div className="as-diff-row-body">
                      <div className="as-diff-row-top">
                        <span className="as-method" data-method={item.method}>
                          {item.method}
                        </span>
                        <span className="as-diff-row-name">{item.name}</span>
                        <span
                          className={`as-diff-status as-diff-status--${item.status}`}
                        >
                          {statusLabel(item.status)}
                        </span>
                      </div>
                      <div className="as-diff-row-url">{item.url}</div>
                      {item.changes.length > 0 && (
                        <div className="as-diff-changes">
                          {item.changes.map((chg, ci) => (
                            <span
                              key={`${item.key}-${chg.field}-${ci}`}
                              className="as-diff-chip"
                              title={
                                chg.before !== undefined || chg.after !== undefined
                                  ? `${chg.field}: ${chg.before ?? ''} → ${chg.after ?? ''}`
                                  : chg.field
                              }
                            >
                              <strong>{chg.field}</strong>
                              {chg.before !== undefined && chg.after !== undefined && (
                                <span className="as-diff-chip-val">
                                  {chg.before.slice(0, 28)} → {chg.after.slice(0, 28)}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })
            )}
          </div>

          <div className="as-diff-footer">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={importBusy}
              onClick={() => setImportPreview(null)}
            >
              <ArrowLeft size={12} aria-hidden="true" />
              <span>{t('diffBackToEdit')}</span>
            </Button>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button type="button" variant="outline" size="sm" disabled={importBusy} onClick={close}>
                {t('close')}
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={importBusy || selectedDiffKeys.size === 0}
                onClick={() => void handleConfirmMerge()}
              >
                <Check size={12} aria-hidden="true" />
                <span>
                  {t('diffConfirmMerge')} ({selectedDiffKeys.size})
                </span>
              </Button>
            </div>
          </div>
        </>,
        true,
      );
    }

    return renderModalShell(
      isCurl ? t('importCurl') : t('importModalTitle'),
      <>
        {!isCurl && (
          <>
            <div className="as-import-url-box">
              <label className="as-import-url-label" htmlFor="as-import-remote-url">
                <Globe size={12} aria-hidden="true" />
                <span>{t('importUrlLabel')}</span>
              </label>
              <div className="as-import-url-row">
                <input
                  id="as-import-remote-url"
                  type="url"
                  className="as-import-url-input"
                  spellCheck={false}
                  autoComplete="off"
                  value={importUrl}
                  disabled={importUrlBusy || importBusy}
                  placeholder={t('importUrlPlaceholder')}
                  onChange={(e) => setImportUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleFetchUrlPreview();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  disabled={importUrlBusy || importBusy || !importUrl.trim()}
                  onClick={() => void handleFetchUrlPreview()}
                >
                  <CloudDownload size={12} aria-hidden="true" />
                  <span>{importUrlBusy ? t('importUrlFetching') : t('importUrlPreviewBtn')}</span>
                </Button>
              </div>
            </div>
            <div className="as-import-divider">
              <span>{t('importOrDivider')}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <label className="as-file-pick-btn">
                <Upload size={12} aria-hidden="true" />
                <span>{t('formDataPickFile')} (.json / .yaml / .yml)</span>
                <input
                  type="file"
                  accept=".json,.yaml,.yml"
                  className="as-sr-only"
                  onChange={handleFileUpload}
                />
              </label>
              <button
                type="button"
                className="as-hub-jump-btn"
                onClick={() => actions.setActiveModal('import-hub')}
              >
                <Library size={12} aria-hidden="true" />
                <span>{t('hubBrowseLink')}</span>
                <ArrowRight size={11} aria-hidden="true" />
              </button>
            </div>
          </>
        )}
        <textarea
          className="as-textarea"
          style={{ minHeight: 190 }}
          value={importText}
          placeholder={
            isCurl
              ? `curl -X POST 'https://api.example.com/v1/login' \n  -H 'Content-Type: application/json' \n  --data-raw '{"email":"demo@example.com"}'`
              : 'Paste OpenAPI 3.0 / Swagger 2.0 (JSON or YAML) or Postman v2.1 Collection JSON…'
          }
          onChange={(e) => setImportText(e.target.value)}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <Button type="button" variant="outline" size="sm" onClick={close}>
            {t('close')}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={importBusy || importUrlBusy || !importText.trim()}
            onClick={() => void handleImportOrPreview()}
          >
            <span>{isCurl ? t('importBtn') : t('importPreviewBtn')}</span>
          </Button>
        </div>
      </>,
    );
  }

  /* ── 2b. API Hub Public Template Gallery Modal ── */
  if (store.activeModal === 'import-hub') {
    const filteredTemplates = filterHubTemplates(API_HUB_TEMPLATES, hubQuery, hubCategory);
    const importedOrigins = new Set(
      store.collections.map((c) => c.source?.origin).filter((o): o is string => Boolean(o)),
    );

    const categoryLabel = (cat: ApiHubCategory): string => {
      switch (cat) {
        case 'ai':
          return t('hubCategoryAi');
        case 'devtools':
          return t('hubCategoryDevtools');
        case 'payments':
          return t('hubCategoryPayments');
        case 'demo':
          return t('hubCategoryDemo');
        default:
          return t('hubCategoryAll');
      }
    };

    const handleCategoryKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % API_HUB_CATEGORIES.length;
      else if (e.key === 'ArrowLeft')
        nextIdx = (idx - 1 + API_HUB_CATEGORIES.length) % API_HUB_CATEGORIES.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = API_HUB_CATEGORIES.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        const nextCat = API_HUB_CATEGORIES[nextIdx];
        if (nextCat) {
          setHubCategory(nextCat);
          const tablist = e.currentTarget.parentElement;
          const btns = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
          btns?.[nextIdx]?.focus();
        }
      }
    };

    const handleImportTemplate = async (tpl: ApiHubTemplate) => {
      const reqId = ++hubReqIdRef.current;
      setHubOfficialError(null);
      setHubImportingKey(`${tpl.id}:sample`);
      try {
        const res = await actions.importRawText(
          serializeHubTemplateSpec(tpl),
          `api-hub:${tpl.id}`,
        );
        if (reqId !== hubReqIdRef.current) return;
        sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
        close();
      } catch (err) {
        if (reqId !== hubReqIdRef.current) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: 'error',
        });
      } finally {
        if (reqId === hubReqIdRef.current) {
          setHubImportingKey(null);
        }
      }
    };

    const handleImportOfficialSpec = async (tpl: ApiHubTemplate) => {
      const reqId = ++hubReqIdRef.current;
      setHubOfficialError(null);
      setHubImportingKey(`${tpl.id}:official`);
      try {
        const res = await actions.importHubOfficialSpec(tpl.id);
        if (reqId !== hubReqIdRef.current) return;
        sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3500 });
        close();
      } catch (err) {
        if (reqId !== hubReqIdRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setHubOfficialError({ template: tpl, message: msg });
        sdk.ui.toast({ message: msg, tone: 'error' });
      } finally {
        if (reqId === hubReqIdRef.current) {
          setHubImportingKey(null);
        }
      }
    };

    return renderModalShell(
      t('hubModalTitle'),
      <>
        <p className="as-hub-hint">{t('hubOfficialHint')}</p>

        {hubOfficialError && (
          <div className="as-hub-error-banner" role="alert">
            <div className="as-hub-error-copy">
              <strong>
                {t('hubOfficialFailedTitle')} ({hubOfficialError.template.name})
              </strong>
              <span>{hubOfficialError.message}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={hubImportingKey !== null}
              onClick={() => void handleImportTemplate(hubOfficialError.template)}
            >
              <CloudDownload size={11} aria-hidden="true" />
              <span>{t('hubFallbackToSample')}</span>
            </Button>
          </div>
        )}

        <div className="as-hub-toolbar">
          <div className="as-hub-search">
            <Search size={12} aria-hidden="true" />
            <input
              type="text"
              value={hubQuery}
              spellCheck={false}
              placeholder={t('hubSearchPlaceholder')}
              aria-label={t('hubSearchPlaceholder')}
              onChange={(e) => setHubQuery(e.target.value)}
            />
            {hubQuery && (
              <button
                type="button"
                className="as-search-clear-btn"
                aria-label={t('clearSearch')}
                title={t('clearSearch')}
                onClick={() => setHubQuery('')}
              >
                <X size={11} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="as-hub-cats" role="tablist" aria-label={t('hubCategoryLabel')}>
            {API_HUB_CATEGORIES.map((cat, idx) => {
              const selected = hubCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className="as-hub-cat-btn"
                  data-active={selected}
                  onKeyDown={(e) => handleCategoryKeyDown(e, idx)}
                  onClick={() => setHubCategory(cat)}
                >
                  {categoryLabel(cat)}
                </button>
              );
            })}
          </div>
        </div>

        <div role="tabpanel" aria-label={categoryLabel(hubCategory)}>
        {filteredTemplates.length === 0 ? (
          <div className="as-empty as-hub-empty">
            <div>{t('hubNoMatch')}</div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                setHubQuery('');
                setHubCategory('all');
              }}
            >
              {t('clearSearch')}
            </Button>
          </div>
        ) : (
          <div className="as-hub-grid">
            {filteredTemplates.map((tpl) => {
              const officialImported = importedOrigins.has(`api-hub-official:${tpl.id}`);
              const sampleImported = importedOrigins.has(`api-hub:${tpl.id}`);
              const anyImported = officialImported || sampleImported;
              const isOfficialBusy = hubImportingKey === `${tpl.id}:official`;
              const isSampleBusy = hubImportingKey === `${tpl.id}:sample`;
              const hasOfficial = Boolean(tpl.officialSpecUrl);
              return (
                <article key={tpl.id} className="as-hub-card">
                  <div className="as-hub-card-head">
                    <div className="as-hub-card-title-wrap">
                      <span className="as-hub-provider">{tpl.provider}</span>
                      <strong className="as-hub-title">{tpl.name}</strong>
                    </div>
                    <div className="as-hub-badges">
                      {anyImported && (
                        <span className="as-hub-imported">
                          <Check size={10} aria-hidden="true" />
                          <span>
                            {officialImported ? t('hubOfficialBadge') : t('hubImportedBadge')}
                          </span>
                        </span>
                      )}
                      <span className="as-hub-version">{tpl.version}</span>
                    </div>
                  </div>

                  <p className="as-hub-desc">
                    {store.locale === 'zh' ? tpl.description.zh : tpl.description.en}
                  </p>

                  <div className="as-hub-meta">
                    <code className="as-hub-baseurl" title={tpl.baseUrl}>
                      {tpl.baseUrl}
                    </code>
                    {hasOfficial && tpl.officialEndpointEstimate && (
                      <span className="as-hub-official-meta">
                        {tpl.officialEndpointEstimate} {t('hubEndpointsUnit')}
                        {tpl.officialSpecSizeHint ? ` · ${tpl.officialSpecSizeHint}` : ''}
                      </span>
                    )}
                  </div>

                  <div className="as-hub-foot">
                    <div className="as-hub-stats">
                      <span className="as-hub-stat-count">
                        {tpl.endpointCount} {t('hubEndpointsUnit')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{tpl.authSummary}</span>
                    </div>
                    <div className="as-hub-actions">
                      {hasOfficial && (
                        <Button
                          type="button"
                          variant={officialImported ? 'outline' : 'default'}
                          size="xs"
                          disabled={hubImportingKey !== null}
                          onClick={() => void handleImportOfficialSpec(tpl)}
                        >
                          <Globe size={11} aria-hidden="true" />
                          <span>
                            {isOfficialBusy
                              ? t('hubImportingOfficial')
                              : t('hubImportOfficial')}
                          </span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant={hasOfficial ? 'outline' : sampleImported ? 'outline' : 'default'}
                        size="xs"
                        disabled={hubImportingKey !== null}
                        onClick={() => void handleImportTemplate(tpl)}
                      >
                        <CloudDownload size={11} aria-hidden="true" />
                        <span>
                          {isSampleBusy
                            ? t('hubImporting')
                            : hasOfficial
                              ? t('hubImportSample')
                              : sampleImported
                                ? t('hubReimport')
                                : t('hubImportOneClick')}
                        </span>
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        </div>
      </>,
      true,
    );
  }

  /* ── 2c. Export Collection Modal (OpenAPI 3.0 / Postman v2.1) ── */
  if (store.activeModal === 'export-collection') {
    const exportFormats: ReadonlyArray<{ id: 'openapi' | 'postman' | 'html' | 'ts-sdk'; label: string }> = [
      { id: 'openapi', label: t('exportFormatOpenApi') },
      { id: 'postman', label: t('exportFormatPostman') },
      { id: 'html', label: t('exportFormatHtmlDoc') },
      { id: 'ts-sdk', label: t('exportFormatTsSdk') },
    ];

    const handleFormatKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % exportFormats.length;
      else if (e.key === 'ArrowLeft')
        nextIdx = (idx - 1 + exportFormats.length) % exportFormats.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = exportFormats.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        const nextFmt = exportFormats[nextIdx];
        if (nextFmt) {
          setExportFormat(nextFmt.id);
          setExportCopied(false);
          const tablist = e.currentTarget.parentElement;
          const btns = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
          btns?.[nextIdx]?.focus();
        }
      }
    };

    const handleCopyExport = async () => {
      if (!exportedCollectionJson) return;
      try {
        await navigator.clipboard.writeText(exportedCollectionJson);
        setExportCopied(true);
        if (exportCopyTimerRef.current) clearTimeout(exportCopyTimerRef.current);
        exportCopyTimerRef.current = setTimeout(() => setExportCopied(false), 1800);
      } catch {
        sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
      }
    };

    const handleDownloadExport = () => {
      if (!exportCollectionTarget || !exportedCollectionJson) return;
      const filename = buildCollectionDownloadFilename(exportCollectionTarget.name, exportFormat);
      const blob = new Blob([exportedCollectionJson], { type: exportFormat === 'html' ? 'text/html;charset=utf-8' : exportFormat === 'ts-sdk' ? 'text/typescript;charset=utf-8' : 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    return renderModalShell(
      t('exportModalTitle'),
      !exportCollectionTarget ? (
        <div className="as-empty">
          <p>{t('exportCollectionEmpty')}</p>
          <Button type="button" variant="outline" size="sm" onClick={close}>
            {t('close')}
          </Button>
        </div>
      ) : (
        <>
          <div className="as-export-head">
            <div className="as-export-meta">
              <strong>{exportCollectionTarget.name}</strong>
              <span>
                {exportCollectionTarget.endpoints.length} {t('hubEndpointsUnit')}
              </span>
            </div>
            <div className="as-export-tabs" role="tablist" aria-label={t('exportFormatLabel')}>
              {exportFormats.map((fmt, idx) => {
                const selected = exportFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    id={`as-export-tab-${fmt.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls="as-export-tabpanel"
                    tabIndex={selected ? 0 : -1}
                    className="as-export-fmt-btn"
                    data-active={selected}
                    onKeyDown={(e) => handleFormatKeyDown(e, idx)}
                    onClick={() => {
                      setExportFormat(fmt.id);
                      setExportCopied(false);
                    }}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="as-export-note">
            <ShieldCheck size={13} aria-hidden="true" />
            <span>{t('exportRedactedNotice')}</span>
          </div>

          <div
            id="as-export-tabpanel"
            role="tabpanel"
            aria-labelledby={`as-export-tab-${exportFormat}`}
          >
            <pre className="as-export-preview">
              <code>{exportedCollectionJson}</code>
            </pre>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <Button type="button" variant="outline" size="sm" onClick={close}>
              {t('close')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void handleCopyExport()}>
              {exportCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              <span>{exportCopied ? t('copied') : t('exportCopyJson')}</span>
            </Button>
            <Button type="button" variant="default" size="sm" onClick={handleDownloadExport}>
              <Download size={12} aria-hidden="true" />
              <span>{t('exportDownloadJson')}</span>
            </Button>
          </div>
        </>
      ),
      true,
    );
  }

  /* ── 3. Mock Server & External CLI Bridge Modal ── */
  if (store.activeModal === 'mock') {
    const handleStartScalarTerminal = async () => {
      const spec = scalarSpecPath.trim() || 'openapi.yaml';
      const cmd = `npx --yes @scalar/cli document mock ${shellQuote(spec)}`;
      const res = await sdk.workbench.terminal.runInTab({
        command: cmd,
        title: 'API Studio: Scalar Mock',
        reuseByTitle: true,
        focus: true,
      });
      if (res.ok) {
        sdk.ui.toast({ message: `Started Scalar Mock in terminal (${spec})`, tone: 'success' });
      } else {
        sdk.ui.toast({ message: res.message || `Terminal unavailable (${res.reason})`, tone: 'error' });
      }
    };

    const handleRunExternalCli = async (tool: { label: string; command: string; cwdRelative?: string }) => {
      const res = await sdk.workbench.terminal.runInTab({
        command: tool.command,
        title: `API Studio: ${tool.label}`,
        cwdRelative: tool.cwdRelative,
        reuseByTitle: true,
        clearBeforeRun: true,
        focus: true,
      });
      if (res.ok) {
        sdk.ui.toast({ message: `Running ${tool.label} in terminal`, tone: 'info' });
      } else {
        sdk.ui.toast({ message: res.message || `Terminal error (${res.reason})`, tone: 'error' });
      }
    };

    const handleAskAiCliFailure = async () => {
      const toolsDesc = store.cliTools.map((c) => `- ${c.label}: \`${c.command}\``).join('\n');
      await sdk.workbench.chat.insertToComposer({
        text: `我在内置终端运行 API 外部测试 CLI 时遇到失败，请结合终端输出和项目代码帮我排查：\n${toolsDesc}\n`,
        mode: 'replace',
        focus: true,
      });
      sdk.ui.toast({ message: 'Inserted CLI debug prompt into chat composer', tone: 'success' });
      close();
    };

    return renderModalShell(
      t('mockModalTitle'),
      <>
        {/* Built-in Worker Mock Mode */}
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            border: '1px solid var(--ui-border, #e4e5e9)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <strong>Built-in Mock Server (127.0.0.1)</strong>
            <Badge variant={store.mock.running ? 'default' : 'secondary'}>
              {store.mock.running ? `Running ${store.mock.baseUrl}` : 'Stopped'}
            </Badge>
          </div>
          {store.mock.running ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'var(--ui-muted-foreground)' }}>
                {store.mock.routeCount} routes · {store.mock.requestCount} requests served
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void actions.applyMockBaseUrlToActiveEnv()}
              >
                <span>{t('useMockBaseUrl')}</span>
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="xs"
                onClick={() => void actions.stopMockServer()}
              >
                <Square size={11} />
                <span>{t('stopMock')}</span>
              </Button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Input
                value={mockPort}
                placeholder="Port (empty = random)"
                className="h-7 w-40 font-mono text-xs"
                onChange={(e) => setMockPort(e.target.value)}
              />
              <Button
                type="button"
                variant="default"
                size="xs"
                onClick={() => {
                  const parsedPort = mockPort.trim() ? Number(mockPort.trim()) : undefined;
                  void actions.startMockServer(
                    parsedPort !== undefined && Number.isInteger(parsedPort) ? parsedPort : undefined,
                  );
                }}
              >
                <Radio size={11} />
                <span>{t('startMock')}</span>
              </Button>
            </div>
          )}
        </div>

        {/* Long-lived Terminal @scalar/cli Mock */}
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            border: '1px solid var(--ui-border, #e4e5e9)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <strong>Long-Lived Terminal Mock (@scalar/cli)</strong>
          <div style={{ display: 'flex', gap: 6 }}>
            <Input
              value={scalarSpecPath}
              placeholder="openapi.yaml"
              className="h-7 flex-1 font-mono text-xs"
              onChange={(e) => setScalarSpecPath(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void handleStartScalarTerminal()}
            >
              <Terminal size={11} />
              <span>{t('startScalarMock')}</span>
            </Button>
          </div>
        </div>

        {/* External CLI Bridge (Bruno / Apifox CLI) */}
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            border: '1px solid var(--ui-border, #e4e5e9)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <strong>{t('cliBridgeTitle')}</strong>
            <div style={{ display: 'flex', gap: 4 }}>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={async () => {
                  const res = await actions.scanWorkspace();
                  sdk.ui.toast({ message: res.message, tone: 'info' });
                }}
              >
                <RefreshCw size={11} />
                <span>{t('rescanCli')}</span>
              </Button>
              <Button type="button" variant="ghost" size="xs" onClick={() => void handleAskAiCliFailure()}>
                <Sparkles size={11} />
                <span>{t('askAiCliError')}</span>
              </Button>
            </div>
          </div>
          {store.cliTools.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--ui-muted-foreground)' }}>
              No `.bru` (Bruno) or `apifox.json` configs discovered yet. Click Rescan Workspace.
            </div>
          ) : (
            store.cliTools.map((tool) => (
              <div
                key={tool.configPath}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '4px 6px',
                  borderRadius: 6,
                  background: 'var(--ui-background, #f4f5f8)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 500 }}>{tool.label}</div>
                  <code style={{ fontSize: 10.5, color: 'var(--ui-muted-foreground)' }}>
                    {tool.command}
                  </code>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => void handleRunExternalCli(tool)}
                >
                  <Play size={11} />
                  <span>{t('runInTerminal')}</span>
                </Button>
              </div>
            ))
          )}
        </div>
      </>,
    );
  }

  /* ── 3.5. WebSocket Live Debugger Modal ── */
  if (store.activeModal === 'ws') {
    return renderModalShell(
      t('wsModalTitle'),
      <WebSocketModalContent store={store} actions={actions} sdk={sdk} ui={ui} t={t} />,
    );
  }

  /* ── 3.6. SSE Live Stream Debugger Modal ── */
  if (store.activeModal === 'sse') {
    return renderModalShell(
      t('sseModalTitle'),
      <SseModalContent store={store} actions={actions} sdk={sdk} ui={ui} t={t} />,
    );
  }

  /* ── 4. Settings Modal (Apifox Sync + Language) ── */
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
          border: '1px solid var(--ui-border, #e4e5e9)',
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
            onClick={async () => {
              await actions.saveApifoxConfig({
                baseUrl: apifoxBaseUrl,
                projectId: apifoxProjectId,
                branchId: apifoxBranchId || undefined,
                folderId: apifoxFolderId || undefined,
                ...(apifoxTokenInput.trim() ? { token: apifoxTokenInput.trim() } : {}),
              });
              setApifoxTokenInput('');
              sdk.ui.toast({ message: 'Apifox configuration saved', tone: 'success' });
            }}
          >
            <span>{t('saveConfig')}</span>
          </Button>
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={syncBusy}
            onClick={async () => {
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
