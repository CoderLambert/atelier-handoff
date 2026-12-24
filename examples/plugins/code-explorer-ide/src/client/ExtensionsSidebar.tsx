/**
 * @file Code Explorer IDE 左侧 Extensions 扩展管理面板组件。
 * @implementation 消费宿主 sdk.workbench.editorExtensions 桥接，提供搜索、分类/推荐筛选、全局与项目级覆盖三态开关、托管安装/卸载、动态设置表单（settingsSchema）与 LSP 运行状态/重启操作，全量遵循 --ce-* / --ui-* 语义令牌与中英双语 i18n。
 * @updated 2026-12-22T21:25:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type {
  AtelierHostSDK,
  CustomLspServerConfig,
  EditorExtensionRuntimeItem,
  EditorExtensionScope,
  EditorExtensionsSnapshot,
  PluginSlotRenderProps,
} from '@atelier/plugin-sdk';
import { CustomLspModal } from './CustomLspModal';
import { LspLogsModal } from './LspLogsModal';
import { PLUGIN_I18N_DICTIONARIES, usePluginI18n, type PluginMessageKey } from './i18n';
import { copyText, PLUGIN_ID, resolvePlatformInstallHint } from './types';

export type ExtensionFilterTab = 'all' | 'recommended' | 'lsp' | 'editor' | 'vim';

interface ExtensionsSidebarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
}

const FILTER_TABS: readonly {
  readonly id: ExtensionFilterTab;
  readonly labelKey: PluginMessageKey;
}[] = [
  { id: 'all', labelKey: 'extensions.filterAll' },
  { id: 'recommended', labelKey: 'extensions.filterRecommended' },
  { id: 'lsp', labelKey: 'extensions.filterLsp' },
  { id: 'editor', labelKey: 'extensions.filterEditor' },
  { id: 'vim', labelKey: 'extensions.filterVim' },
];

function isPluginMessageKey(
  key: string,
  dict: Readonly<Record<PluginMessageKey, string>>,
): key is PluginMessageKey {
  return Object.prototype.hasOwnProperty.call(dict, key);
}

function getStatusTone(
  item: EditorExtensionRuntimeItem,
  isLocallyInstalling = false,
): 'ok' | 'warn' | 'err' | 'muted' | 'installing' {
  if (item.installState === 'installing' || isLocallyInstalling) return 'installing';
  if (!item.effectiveEnabled) return 'muted';
  if (item.manifest.kind === 'formatter') {
    if (item.installState === 'not-installed') return 'warn';
    if (item.installState === 'failed') return 'err';
    return 'ok';
  }
  if (item.manifest.kind !== 'lsp-server') return 'ok';
  if (item.installState === 'failed') return 'err';
  if (item.installState === 'not-installed') return 'muted';
  switch (item.runtimeState) {
    case 'ready':
    case 'idle':
      return 'ok';
    case 'starting':
      return 'warn';
    case 'unavailable':
    case 'broken':
      return 'err';
    default:
      return 'muted';
  }
}

function getRuntimeLabelKey(
  item: EditorExtensionRuntimeItem,
  isLocallyInstalling = false,
): PluginMessageKey {
  if (item.installState === 'installing' || isLocallyInstalling) return 'extensions.installing';
  if (!item.effectiveEnabled) return 'extensions.statusDisabled';
  if (item.manifest.kind === 'formatter') {
    if (item.installState === 'not-installed') return 'extensions.statusMissingBinary';
    if (item.installState === 'failed') return 'extensions.statusError';
    return 'extensions.statusActive';
  }
  if (item.manifest.kind !== 'lsp-server') return 'extensions.statusActive';
  if (item.installState === 'failed') return 'extensions.statusError';
  if (item.installState === 'not-installed') return 'extensions.statusNotInstalled';
  switch (item.runtimeState) {
    case 'ready':
      return 'extensions.statusRunning';
    case 'starting':
      return 'extensions.statusStarting';
    case 'idle':
      return 'extensions.statusIdle';
    case 'unavailable':
      return 'extensions.statusMissingBinary';
    case 'broken':
      return 'extensions.statusError';
    default:
      return 'extensions.statusDisabled';
  }
}

function getKindBadgeKey(kind: EditorExtensionRuntimeItem['manifest']['kind']): PluginMessageKey {
  switch (kind) {
    case 'lsp-server':
      return 'extensions.kindLsp';
    case 'snippet-pack':
      return 'extensions.kindSnippets';
    case 'formatter':
      return 'extensions.kindFormatter';
    case 'schema-catalog':
      return 'extensions.kindSchema';
    case 'vim-extension':
      return 'extensions.kindVim';
    default:
      return 'extensions.kindFeature';
  }
}

export function filterExtensionItems(
  items: readonly EditorExtensionRuntimeItem[],
  query: string,
  tab: ExtensionFilterTab,
  resolveText: (key: string) => string,
): readonly EditorExtensionRuntimeItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (tab === 'recommended' && !item.recommended) return false;
    if (tab === 'lsp' && item.manifest.kind !== 'lsp-server') return false;
    if (tab === 'vim' && item.manifest.kind !== 'vim-extension') return false;
    if (tab === 'editor' && (item.manifest.kind === 'lsp-server' || item.manifest.kind === 'vim-extension')) return false;
    if (!normalizedQuery) return true;
    const name = resolveText(item.manifest.nameKey).toLowerCase();
    const desc = resolveText(item.manifest.descriptionKey).toLowerCase();
    const id = item.manifest.id.toLowerCase();
    const langs = item.manifest.languages.join(' ').toLowerCase();
    return (
      name.includes(normalizedQuery) ||
      desc.includes(normalizedQuery) ||
      id.includes(normalizedQuery) ||
      langs.includes(normalizedQuery)
    );
  });
}

type SettingField = NonNullable<EditorExtensionRuntimeItem['manifest']['settingsSchema']>[number];

function resolveSettingValue(item: EditorExtensionRuntimeItem, field: SettingField): unknown {
  const raw = item.effectiveSettings[field.key];
  return raw !== undefined ? raw : field.defaultValue;
}

export function ExtensionsSidebar({ projectId, sdk }: ExtensionsSidebarProps) {
  const { locale, t } = usePluginI18n();
  const dict = PLUGIN_I18N_DICTIONARIES[locale];
  const extApi = sdk.workbench?.editorExtensions;

  const [snapshot, setSnapshot] = useState<EditorExtensionsSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [query, setQuery] = useState<string>('');
  const [filterTab, setFilterTab] = useState<ExtensionFilterTab>('all');
  const [vimModeEnabled, setVimModeEnabled] = useState<boolean>(
    () => sdk.workbench?.getShortcutPreferences?.().editorKeymapMode === 'vim',
  );
  useEffect(() => {
    setVimModeEnabled(sdk.workbench?.getShortcutPreferences?.().editorKeymapMode === 'vim');
    return sdk.workbench?.onDidChangeShortcutPreferences?.((next) => {
      setVimModeEnabled(next.editorKeymapMode === 'vim');
    });
  }, [sdk]);
  const [scope, setScope] = useState<EditorExtensionScope>('global');
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmUninstallId, setConfirmUninstallId] = useState<string | null>(null);
  const [confirmDeleteCustomId, setConfirmDeleteCustomId] = useState<string | null>(null);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [editingCustomServer, setEditingCustomServer] = useState<CustomLspServerConfig | null>(null);
  const [logsTarget, setLogsTarget] = useState<{ readonly id: string; readonly name: string } | null>(null);
  const [expandedSettingsId, setExpandedSettingsId] = useState<string | null>(null);
  const [draftInputs, setDraftInputs] = useState<Readonly<Record<string, string>>>({});
  const [copiedHintId, setCopiedHintId] = useState<string | null>(null);
  const copyHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [installingSince, setInstallingSince] = useState<Readonly<Record<string, number>>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    return () => {
      if (copyHintTimerRef.current) clearTimeout(copyHintTimerRef.current);
    };
  }, []);

  const resolveManifestText = useCallback(
    (key: string): string => (isPluginMessageKey(key, dict) ? t(key) : key),
    [dict, t],
  );

  const handleCopyInstallHint = useCallback((id: string, cmd: string) => {
    void copyText(cmd)
      .then(() => {
        setCopiedHintId(id);
        if (copyHintTimerRef.current) clearTimeout(copyHintTimerRef.current);
        copyHintTimerRef.current = setTimeout(() => {
          copyHintTimerRef.current = null;
          setCopiedHintId((prev) => (prev === id ? null : prev));
        }, 1600);
      })
      .catch(() => undefined);
  }, []);

  const tRef = useRef(t);
  tRef.current = t;

  // If projectId becomes unavailable, fall back to global scope cleanly.
  useEffect(() => {
    if (!projectId && scope === 'project') {
      setScope('global');
    }
  }, [projectId, scope]);

  // Clear per-project UI state on project switch and unsaved setting drafts on scope switch.
  useEffect(() => {
    setSnapshot(null);
    setError('');
    setConfirmUninstallId(null);
    setExpandedSettingsId(null);
    setDraftInputs({});
  }, [projectId]);

  useEffect(() => {
    setDraftInputs({});
  }, [scope]);

  const loadSnapshot = useCallback(async () => {
    if (!extApi) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    const res = await extApi.list({ projectId: projectId ?? null });
    if (res.ok) {
      setSnapshot(res.data);
    } else {
      setError(res.message ?? tRef.current('extensions.loadError'));
    }
    setLoading(false);
  }, [extApi, projectId]);

  useEffect(() => {
    let alive = true;
    if (!extApi) {
      setLoading(false);
      return;
    }
    void (async () => {
      setLoading(true);
      const res = await extApi.list({ projectId: projectId ?? null });
      if (!alive) return;
      if (res.ok) {
        setSnapshot(res.data);
        setError('');
      } else {
        setError(res.message ?? tRef.current('extensions.loadError'));
      }
      setLoading(false);
    })();

    const unsubscribe = extApi.onDidChange(
      () => {
        if (!alive) return;
        void extApi.list({ projectId: projectId ?? null }).then((next) => {
          if (alive && next.ok) {
            setSnapshot(next.data);
          }
        });
      },
      { projectId: projectId ?? null },
    );

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [extApi, projectId]);

  const withBusy = useCallback(async (extensionId: string, action: () => Promise<void>) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      next.add(extensionId);
      return next;
    });
    try {
      await action();
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(extensionId);
        return next;
      });
    }
  }, []);

  const applyUpdatedItem = useCallback((updated: EditorExtensionRuntimeItem) => {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) => (it.manifest.id === updated.manifest.id ? updated : it)),
          }
        : prev,
    );
  }, []);

  const handleSetEnabled = useCallback(
    (extensionId: string, targetScope: EditorExtensionScope, enabled: boolean | null) => {
      if (!extApi) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.setEnabled({
          extensionId,
          scope: targetScope,
          enabled,
          projectId: projectId ?? null,
        });
        if (res.ok) {
          applyUpdatedItem(res.data);
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy],
  );

  const handleUpdateSetting = useCallback(
    (extensionId: string, key: string, value: unknown) => {
      if (!extApi) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.updateSettings({
          extensionId,
          scope,
          projectId: projectId ?? null,
          patch: { [key]: value },
        });
        if (res.ok) {
          applyUpdatedItem(res.data);
          const draftKey = `${extensionId}:${key}`;
          setDraftInputs((prev) => {
            if (!(draftKey in prev)) return prev;
            const next = { ...prev };
            delete next[draftKey];
            return next;
          });
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, scope, sdk.ui, t, withBusy],
  );

  const handleInstall = useCallback(
    (extensionId: string) => {
      if (!extApi) return;
      const startedAt = Date.now();
      setNowMs(startedAt);
      setInstallingSince((prev) => ({ ...prev, [extensionId]: startedAt }));
      void withBusy(extensionId, async () => {
        try {
          const res = await extApi.install({ extensionId, projectId });
          if (res.ok) {
            applyUpdatedItem(res.data);
            sdk.ui.toast({
              message: t('extensions.installedToast', {
                name: resolveManifestText(res.data.manifest.nameKey),
              }),
              tone: 'success',
              durationMs: 2200,
            });
          } else {
            sdk.ui.toast({
              message: res.message ?? t('extensions.actionFailed'),
              tone: 'error',
              durationMs: 2600,
            });
          }
        } finally {
          setInstallingSince((prev) => {
            if (!(extensionId in prev)) return prev;
            const next = { ...prev };
            delete next[extensionId];
            return next;
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, resolveManifestText, sdk.ui, t, withBusy],
  );

  const handleUninstall = useCallback(
    (extensionId: string) => {
      if (!extApi) return;
      setConfirmUninstallId(null);
      void withBusy(extensionId, async () => {
        const res = await extApi.uninstall({ extensionId, projectId });
        if (res.ok) {
          applyUpdatedItem(res.data);
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy],
  );

  const handleRestart = useCallback(
    (extensionId: string) => {
      if (!extApi || !projectId) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.restart({ extensionId, projectId });
        if (res.ok) {
          applyUpdatedItem(res.data);
          sdk.ui.toast({
            message: t('extensions.restarted'),
            tone: 'info',
            durationMs: 2000,
          });
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy],
  );

  const items = snapshot?.items ?? [];
  const serverInstallingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of items) {
      if (item.installState === 'installing') ids.add(item.manifest.id);
    }
    return ids;
  }, [items]);

  useEffect(() => {
    setInstallingSince((prev) => {
      let changed = false;
      const next = { ...prev };
      const ts = Date.now();
      for (const id of serverInstallingIds) {
        if (!(id in next)) {
          next[id] = ts;
          changed = true;
        }
      }
      for (const id of Object.keys(next)) {
        if (!serverInstallingIds.has(id) && !busyIds.has(id)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [busyIds, serverInstallingIds]);

  const activeInstallingIds = useMemo(() => {
    const ids = new Set<string>(Object.keys(installingSince));
    for (const id of serverInstallingIds) {
      ids.add(id);
    }
    return ids;
  }, [installingSince, serverInstallingIds]);

  useEffect(() => {
    if (activeInstallingIds.size === 0) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeInstallingIds]);
  const enabledCount = useMemo(() => items.filter((item) => item.effectiveEnabled).length, [items]);
  const filteredItems = useMemo(
    () => filterExtensionItems(items, query, filterTab, resolveManifestText),
    [filterTab, items, query, resolveManifestText],
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % FILTER_TABS.length;
    else if (event.key === 'ArrowLeft')
      nextIdx = (idx - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = FILTER_TABS.length - 1;
    else return;
    event.preventDefault();
    const target = FILTER_TABS[nextIdx];
    if (target) setFilterTab(target.id);
  };

  if (!extApi) {
    return (
      <div className="ce-ext-sidebar" data-plugin-id={PLUGIN_ID}>
        <div className="ce-ext-empty">{t('extensions.unavailable')}</div>
      </div>
    );
  }

  return (
    <div className="ce-ext-sidebar" data-plugin-id={PLUGIN_ID}>
      <div className="ce-ext-header">
        <div className="ce-ext-title-row">
          <span className="ce-ext-title">{t('extensions.title')}</span>
          <span className="ce-ext-count">
            {t('extensions.enabledCount', { enabled: enabledCount, total: items.length })}
          </span>
        </div>
        <div className="ce-ext-header-actions">
          {extApi.upsertCustomLsp && (
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-add-btn"
              title={t('extensions.addCustomLsp')}
              onClick={() => {
                setEditingCustomServer(null);
                setCustomModalOpen(true);
              }}
            >
              + LSP
            </button>
          )}
          <button
            type="button"
            className="ce-icon-btn"
            title={t('extensions.refresh')}
            aria-label={t('extensions.refresh')}
            onClick={() => void loadSnapshot()}
          >
            ↻
          </button>
        </div>
      </div>

      <div className="ce-ext-controls">
        <div className="ce-ext-scope-bar" role="radiogroup" aria-label={t('extensions.scopeLabel')}>
          <button
            type="button"
            role="radio"
            aria-checked={scope === 'global'}
            className="ce-ext-scope-btn"
            data-active={scope === 'global'}
            onClick={() => setScope('global')}
          >
            {t('extensions.scopeGlobal')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={scope === 'project'}
            className="ce-ext-scope-btn"
            data-active={scope === 'project'}
            disabled={!projectId}
            onClick={() => setScope('project')}
          >
            {t('extensions.scopeProject')}
          </button>
        </div>

        <div className="ce-ext-search-wrap">
          <input
            type="text"
            className="ce-input ce-ext-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('extensions.searchPlaceholder')}
            aria-label={t('extensions.searchAria')}
          />
          {query && (
            <button
              type="button"
              className="ce-icon-btn ce-icon-btn--sm ce-ext-search-clear"
              title={t('extensions.clearFilter')}
              aria-label={t('extensions.clearFilter')}
              onClick={() => setQuery('')}
            >
              ×
            </button>
          )}
        </div>

        <div className="ce-ext-tabs" role="tablist" aria-label={t('extensions.filterAria')}>
          {FILTER_TABS.map((tab, idx) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className="ce-ext-tab"
                data-active={active}
                onClick={() => setFilterTab(tab.id)}
                onKeyDown={(ev) => handleTabKeyDown(ev, idx)}
              >
                {t(tab.labelKey)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="ce-ext-list">
        {filterTab === 'vim' && !vimModeEnabled && (
          <div className="ce-vim-banner" role="status">
            <span>{t('extensions.vimInactiveNotice')}</span>
            {sdk.workbench?.setEditorKeymapMode && (
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-vim-banner-btn"
                onClick={() => void sdk.workbench.setEditorKeymapMode?.('vim')}
              >
                {t('extensions.vimEnableAction')}
              </button>
            )}
          </div>
        )}
        {loading && items.length === 0 ? (
          <div className="ce-ext-empty">{t('extensions.loading')}</div>
        ) : error && items.length === 0 ? (
          <div className="ce-ext-empty">
            <div>{error}</div>
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              onClick={() => void loadSnapshot()}
            >
              {t('extensions.retry')}
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="ce-ext-empty">
            <div>{t('extensions.emptyFilter')}</div>
            {(query || filterTab !== 'all') && (
              <button
                type="button"
                className="ce-btn ce-btn-outline"
                onClick={() => {
                  setQuery('');
                  setFilterTab('all');
                }}
              >
                {t('extensions.clearFilter')}
              </button>
            )}
          </div>
        ) : (
          filteredItems.map((item) => {
            const id = item.manifest.id;
            const name = resolveManifestText(item.manifest.nameKey);
            const description = resolveManifestText(item.manifest.descriptionKey);
            const busy = busyIds.has(id);
            const isInstalling = item.installState === 'installing' || id in installingSince;
            const elapsedSec = isInstalling
              ? Math.max(0, Math.floor((nowMs - (installingSince[id] ?? nowMs)) / 1000))
              : 0;
            const tone = getStatusTone(item, isInstalling);
            const statusLabel = t(getRuntimeLabelKey(item, isInstalling));
            const isLsp = item.manifest.kind === 'lsp-server';
            const schema = item.manifest.settingsSchema ?? [];
            const hasSettings = schema.length > 0;
            const settingsExpanded = expandedSettingsId === id;

            return (
              <div
                key={id}
                className="ce-ext-card"
                data-enabled={item.effectiveEnabled}
                data-installing={isInstalling || undefined}
              >
                <div className="ce-ext-card-top">
                  <div className="ce-ext-card-heading">
                    <span className="ce-ext-card-name" title={name}>
                      {name}
                    </span>
                    <div className="ce-ext-badges">
                      <span className="ce-ext-badge">{t(getKindBadgeKey(item.manifest.kind))}</span>
                      {item.manifest.custom && (
                        <span className="ce-ext-badge ce-ext-badge--custom">
                          {t('extensions.customBadge')}
                        </span>
                      )}
                      {item.recommended && (
                        <span className="ce-ext-badge ce-ext-badge--rec">
                          {t('extensions.recommendedBadge')}
                        </span>
                      )}
                      {scope === 'global' && item.projectOverride !== null && (
                        <span className="ce-ext-badge ce-ext-badge--override">
                          {t('extensions.projectOverrideBadge')}
                        </span>
                      )}
                    </div>
                  </div>

                  {scope === 'global' && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.globalEnabled}
                      aria-label={name}
                      disabled={busy}
                      className="ce-ext-switch"
                      data-checked={item.globalEnabled}
                      onClick={() => handleSetEnabled(id, 'global', !item.globalEnabled)}
                    >
                      <span className="ce-ext-switch-thumb" />
                    </button>
                  )}
                </div>

                <div className="ce-ext-card-desc">{description}</div>

                <div className="ce-ext-card-footer">
                  <div className="ce-ext-footer-meta">
                    <div className="ce-ext-status" data-tone={tone}>
                      <span className="ce-ext-status-dot" />
                      <span className="ce-ext-status-text">{statusLabel}</span>
                      {item.resolvedVersion && (
                        <span className="ce-ext-version">v{item.resolvedVersion}</span>
                      )}
                    </div>
                    {item.resolvedSource && item.resolvedSource !== 'builtin' && (
                      <span className="ce-ext-lang-tag">
                        {item.resolvedSource === 'workspace'
                          ? t('extensions.sourceWorkspace')
                          : item.resolvedSource === 'managed'
                            ? t('extensions.sourceManaged')
                            : t('extensions.sourceSystemPath')}
                      </span>
                    )}
                  </div>

                  <div className="ce-ext-footer-actions">
                    {item.manifest.installable &&
                      (item.installState === 'not-installed' ||
                        item.installState === 'failed' ||
                        isInstalling) && (
                        <button
                          type="button"
                          className="ce-btn ce-btn-outline ce-ext-restart-btn"
                          data-installing={isInstalling || undefined}
                          disabled={busy || isInstalling}
                          onClick={() => handleInstall(id)}
                        >
                          {isInstalling && <span className="ce-ext-spinner" aria-hidden="true" />}
                          <span>
                            {isInstalling ? t('extensions.installing') : t('extensions.install')}
                          </span>
                        </button>
                      )}
                    {item.manifest.installable &&
                      item.installState === 'installed' &&
                      item.resolvedSource === 'managed' &&
                      (confirmUninstallId === id ? (
                        <>
                          <button
                            type="button"
                            className="ce-btn ce-btn-outline ce-ext-restart-btn"
                            disabled={busy}
                            onClick={() => handleUninstall(id)}
                          >
                            {t('extensions.confirmUninstall')}
                          </button>
                          <button
                            type="button"
                            className="ce-btn ce-btn-outline ce-ext-restart-btn"
                            disabled={busy}
                            onClick={() => setConfirmUninstallId(null)}
                          >
                            {t('extensions.cancel')}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="ce-btn ce-btn-outline ce-ext-restart-btn"
                          disabled={busy}
                          onClick={() => setConfirmUninstallId(id)}
                        >
                          {t('extensions.uninstall')}
                        </button>
                      ))}
                    {hasSettings && (
                      <button
                        type="button"
                        className="ce-btn ce-btn-outline ce-ext-restart-btn"
                        aria-expanded={settingsExpanded}
                        onClick={() => setExpandedSettingsId(settingsExpanded ? null : id)}
                      >
                        {t('extensions.settings')}
                      </button>
                    )}
                    {item.manifest.custom && extApi.upsertCustomLsp && (
                      <button
                        type="button"
                        className="ce-btn ce-btn-outline ce-ext-restart-btn"
                        disabled={busy}
                        onClick={() => {
                          const spec = item.manifest.launchSpec;
                          setEditingCustomServer({
                            id: item.manifest.id,
                            name: item.manifest.nameKey,
                            description: item.manifest.descriptionKey,
                            enabled: item.globalEnabled,
                            languageId: item.manifest.languages[0] ?? 'plaintext',
                            extensions: [...(spec?.extensions ?? [])],
                            filenames: [...(spec?.filenames ?? [])],
                            command: spec?.binary ?? '',
                            args: [...(spec?.args ?? [])],
                            rootMarkers: [...(spec?.rootMarkers ?? ['.git'])],
                            requireRootMarker: spec?.requireRootMarker ?? false,
                            ...(spec?.languageIdByExtension
                              ? { languageIdByExtension: { ...spec.languageIdByExtension } }
                              : {}),
                            ...(spec?.env ? { env: { ...spec.env } } : {}),
                            ...(spec?.initializeTimeoutMs
                              ? { initializeTimeoutMs: spec.initializeTimeoutMs }
                              : {}),
                            ...(spec?.initializationOptions
                              ? { initializationOptions: { ...spec.initializationOptions } }
                              : {}),
                            ...(spec?.defaultSettings
                              ? { settings: { ...spec.defaultSettings } }
                              : {}),
                          });
                          setCustomModalOpen(true);
                        }}
                      >
                        {t('extensions.edit')}
                      </button>
                    )}
                    {item.manifest.custom &&
                      extApi.deleteCustomLsp &&
                      (confirmDeleteCustomId === id ? (
                        <>
                          <button
                            type="button"
                            className="ce-btn ce-btn-danger ce-ext-restart-btn"
                            disabled={busy}
                            onClick={() => {
                              setConfirmDeleteCustomId(null);
                              void extApi.deleteCustomLsp?.({ id }).then(() => void loadSnapshot());
                            }}
                          >
                            {t('extensions.confirmDelete')}
                          </button>
                          <button
                            type="button"
                            className="ce-btn ce-btn-outline ce-ext-restart-btn"
                            disabled={busy}
                            onClick={() => setConfirmDeleteCustomId(null)}
                          >
                            {t('extensions.cancel')}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="ce-btn ce-btn-outline ce-ext-restart-btn"
                          disabled={busy}
                          onClick={() => setConfirmDeleteCustomId(id)}
                        >
                          {t('extensions.delete')}
                        </button>
                      ))}
                    {isLsp && projectId && item.effectiveEnabled && extApi.getLspLogs && (
                      <button
                        type="button"
                        className="ce-btn ce-btn-outline ce-ext-restart-btn"
                        disabled={busy || isInstalling}
                        onClick={() =>
                          setLogsTarget({
                            id: item.manifest.lspServerId ?? id,
                            name,
                          })
                        }
                      >
                        {t('extensions.logs')}
                      </button>
                    )}
                    {isLsp && projectId && item.effectiveEnabled && (
                      <button
                        type="button"
                        className="ce-btn ce-btn-outline ce-ext-restart-btn"
                        disabled={busy || isInstalling}
                        onClick={() => handleRestart(id)}
                      >
                        {t('extensions.restart')}
                      </button>
                    )}
                  </div>
                </div>

                {isInstalling && (
                  <div
                    className="ce-ext-progress"
                    role="progressbar"
                    aria-busy="true"
                    aria-label={t('extensions.installingProgress')}
                  >
                    <div className="ce-ext-progress-meta">
                      <span>{t('extensions.installingProgress')}</span>
                      <span className="ce-ext-progress-elapsed">{elapsedSec}s</span>
                    </div>
                    <div className="ce-ext-progress-track">
                      <div className="ce-ext-progress-bar" />
                    </div>
                  </div>
                )}

                {!item.manifest.installable &&
                  item.effectiveEnabled &&
                  (item.installState === 'not-installed' ||
                    (isLsp && item.runtimeState === 'unavailable')) &&
                  (() => {
                    const installCmd = resolvePlatformInstallHint(item.manifest.installHints);
                    if (!installCmd) return null;
                    const isCopied = copiedHintId === id;
                    return (
                      <div className="ce-ext-install-hint">
                        <code className="ce-ext-install-cmd" title={installCmd}>
                          {installCmd}
                        </code>
                        <button
                          type="button"
                          className="ce-btn ce-btn-outline ce-ext-copy-btn"
                          data-copied={isCopied || undefined}
                          title={t('extensions.copyInstallCmd')}
                          onClick={() => handleCopyInstallHint(id, installCmd)}
                        >
                          {isCopied ? t('extensions.copied') : t('extensions.copy')}
                        </button>
                        <button
                          type="button"
                          className="ce-btn ce-btn-outline ce-ext-copy-btn"
                          disabled={busy}
                          title={t('extensions.redetectTitle')}
                          onClick={() => {
                            if (isLsp && projectId) {
                              void handleRestart(id);
                            } else {
                              void loadSnapshot();
                            }
                          }}
                        >
                          {t('extensions.redetect')}
                        </button>
                      </div>
                    );
                  })()}

                {scope === 'project' && projectId && (
                  <div
                    className="ce-ext-override-bar"
                    role="radiogroup"
                    aria-label={t('extensions.overrideAria', { name })}
                  >
                    {(
                      [
                        { value: null, labelKey: 'extensions.overrideInherit' },
                        { value: true, labelKey: 'extensions.overrideOn' },
                        { value: false, labelKey: 'extensions.overrideOff' },
                      ] as const
                    ).map((opt) => {
                      const active = item.projectOverride === opt.value;
                      return (
                        <button
                          key={String(opt.value)}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={busy}
                          className="ce-ext-override-btn"
                          data-active={active}
                          onClick={() => handleSetEnabled(id, 'project', opt.value)}
                        >
                          {t(opt.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                )}

                {hasSettings && settingsExpanded && (
                  <div className="ce-ext-settings">
                    {schema.map((field) => {
                      const fieldLabel = resolveManifestText(field.labelKey);
                      const fieldDesc = field.descriptionKey
                        ? resolveManifestText(field.descriptionKey)
                        : '';
                      const currentValue = resolveSettingValue(item, field);
                      const draftKey = `${id}:${field.key}`;

                      if (field.type === 'boolean') {
                        const checked = Boolean(currentValue);
                        return (
                          <div key={field.key} className="ce-ext-setting-field">
                            <div className="ce-ext-setting-row">
                              <span className="ce-ext-setting-label">{fieldLabel}</span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={checked}
                                aria-label={fieldLabel}
                                disabled={busy}
                                className="ce-ext-switch"
                                data-checked={checked}
                                onClick={() => handleUpdateSetting(id, field.key, !checked)}
                              >
                                <span className="ce-ext-switch-thumb" />
                              </button>
                            </div>
                            {fieldDesc && <div className="ce-ext-setting-desc">{fieldDesc}</div>}
                          </div>
                        );
                      }

                      if (
                        field.type === 'enum' &&
                        field.enumValues &&
                        field.enumValues.length > 0
                      ) {
                        const activeEnum = String(currentValue ?? '');
                        return (
                          <div key={field.key} className="ce-ext-setting-field">
                            <span className="ce-ext-setting-label">{fieldLabel}</span>
                            {fieldDesc && <div className="ce-ext-setting-desc">{fieldDesc}</div>}
                            <div
                              className="ce-ext-enum-group"
                              role="radiogroup"
                              aria-label={fieldLabel}
                            >
                              {field.enumValues.map((option) => {
                                const active = activeEnum === option;
                                return (
                                  <button
                                    key={option}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={busy}
                                    className="ce-ext-enum-btn"
                                    data-active={active}
                                    onClick={() => handleUpdateSetting(id, field.key, option)}
                                  >
                                    {option}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }

                      const currentText = String(currentValue ?? '');
                      const draftText =
                        draftInputs[draftKey] !== undefined ? draftInputs[draftKey] : currentText;

                      return (
                        <div key={field.key} className="ce-ext-setting-field">
                          <span className="ce-ext-setting-label">{fieldLabel}</span>
                          {fieldDesc && <div className="ce-ext-setting-desc">{fieldDesc}</div>}
                          <div className="ce-ext-setting-input-row">
                            <input
                              type={field.type === 'number' ? 'number' : 'text'}
                              className="ce-input ce-ext-setting-input"
                              aria-label={fieldLabel}
                              value={draftText}
                              min={field.min}
                              max={field.max}
                              onChange={(ev) =>
                                setDraftInputs((prev) => ({
                                  ...prev,
                                  [draftKey]: ev.target.value,
                                }))
                              }
                            />
                            <button
                              type="button"
                              className="ce-btn ce-btn-outline ce-ext-restart-btn"
                              disabled={busy || draftText === currentText}
                              onClick={() => {
                                const nextVal =
                                  field.type === 'number' ? Number(draftText) : draftText.trim();
                                handleUpdateSetting(id, field.key, nextVal);
                              }}
                            >
                              {t('extensions.save')}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {item.lastError && (
                  <div className="ce-ext-error-note" title={item.lastError}>
                    {item.lastError}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      {customModalOpen && extApi.upsertCustomLsp && (
        <CustomLspModal
          initialServer={editingCustomServer}
          existingBuiltinLanguages={
            new Set(
              items
                .filter((it) => it.manifest.kind === 'lsp-server' && !it.manifest.custom)
                .flatMap((it) => it.manifest.languages.map((l) => l.toLowerCase())),
            )
          }
          projectId={projectId}
          onSave={async (server) => {
            const res = await extApi.upsertCustomLsp?.(server);
            if (!res || !res.ok) {
              return res?.message ?? t('extensions.actionFailed');
            }
            await loadSnapshot();
            return null;
          }}
          onTest={
            extApi.testCustomLsp
              ? async (server) => {
                  const res = await extApi.testCustomLsp?.({ server, projectId });
                  return res && res.ok ? res.data : null;
                }
              : undefined
          }
          onClose={() => {
            setCustomModalOpen(false);
            setEditingCustomServer(null);
          }}
        />
      )}
      {logsTarget && extApi.getLspLogs && (
        <LspLogsModal
          serverId={logsTarget.id}
          serverName={logsTarget.name}
          fetchLogs={async () => {
            const res = await extApi.getLspLogs?.({ serverId: logsTarget.id, projectId });
            return res && res.ok ? res.data : [];
          }}
          onClose={() => setLogsTarget(null)}
        />
      )}
    </div>
  );
}
