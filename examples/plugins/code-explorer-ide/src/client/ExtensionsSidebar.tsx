/**
 * @file Code Explorer IDE 左侧 Extensions 扩展管理面板组件。
 * @implementation 消费宿主 sdk.workbench.editorExtensions 桥接，协调筛选状态、RPC 操作与弹窗，卡片与动态表单委托至 extensions/ 子模块。
 * @updated 2026-12-29T22:45:00-08:00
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
import { ExtensionCard } from './extensions/ExtensionCard';
import {
  FILTER_TABS,
  filterExtensionItems,
  isPluginMessageKey,
  type ExtensionFilterTab,
} from './extensions/model';
import { PLUGIN_I18N_DICTIONARIES, usePluginI18n } from './i18n';
import { copyText, PLUGIN_ID } from './types';
import { HostTooltip } from './host-ui-registry';
export { filterExtensionItems, type ExtensionFilterTab };
interface ExtensionsSidebarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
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
  const [editingCustomServer, setEditingCustomServer] = useState<CustomLspServerConfig | null>(
    null,
  );
  const [logsTarget, setLogsTarget] = useState<{
    readonly id: string;
    readonly name: string;
  } | null>(null);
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

  const items = useMemo(() => snapshot?.items ?? [], [snapshot?.items]);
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
            <HostTooltip content={t('extensions.addCustomLsp')}>
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-ext-add-btn"
                onClick={() => {
                  setEditingCustomServer(null);
                  setCustomModalOpen(true);
                }}
              >
                + LSP
              </button>
            </HostTooltip>
          )}
          <HostTooltip content={t('extensions.refresh')}>
            <button
              type="button"
              className="ce-icon-btn"
              aria-label={t('extensions.refresh')}
              onClick={() => void loadSnapshot()}
            >
              ↻
            </button>
          </HostTooltip>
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
            <HostTooltip content={t('extensions.clearFilter')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm ce-ext-search-clear"
                aria-label={t('extensions.clearFilter')}
                onClick={() => setQuery('')}
              >
                ×
              </button>
            </HostTooltip>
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
            const isInstalling = item.installState === 'installing' || id in installingSince;
            const elapsedSec = isInstalling
              ? Math.max(0, Math.floor((nowMs - (installingSince[id] ?? nowMs)) / 1000))
              : 0;
            return (
              <ExtensionCard
                key={id}
                item={item}
                projectId={projectId}
                scope={scope}
                busy={busyIds.has(id)}
                isInstalling={isInstalling}
                elapsedSec={elapsedSec}
                confirmUninstall={confirmUninstallId === id}
                confirmDeleteCustom={confirmDeleteCustomId === id}
                settingsExpanded={expandedSettingsId === id}
                copiedHint={copiedHintId === id}
                canEditCustom={Boolean(extApi.upsertCustomLsp)}
                canDeleteCustom={Boolean(extApi.deleteCustomLsp)}
                canViewLogs={Boolean(extApi.getLspLogs)}
                draftInputs={draftInputs}
                redetectLabel={t('extensions.redetect')}
                redetectTitle={t('extensions.redetectTitle')}
                resolveManifestText={resolveManifestText}
                onSetEnabled={handleSetEnabled}
                onInstall={handleInstall}
                onRequestUninstall={setConfirmUninstallId}
                onConfirmUninstall={handleUninstall}
                onToggleSettings={(extId) =>
                  setExpandedSettingsId((prev) => (prev === extId ? null : extId))
                }
                onEditCustom={(server) => {
                  setEditingCustomServer(server);
                  setCustomModalOpen(true);
                }}
                onRequestDeleteCustom={setConfirmDeleteCustomId}
                onConfirmDeleteCustom={(extId) => {
                  setConfirmDeleteCustomId(null);
                  void extApi.deleteCustomLsp?.({ id: extId }).then(() => void loadSnapshot());
                }}
                onOpenLogs={setLogsTarget}
                onRestart={handleRestart}
                onRedetect={(extId, isLsp) => {
                  if (isLsp && projectId) {
                    void handleRestart(extId);
                  } else {
                    void loadSnapshot();
                  }
                }}
                onCopyInstallHint={handleCopyInstallHint}
                onDraftChange={(draftKey, value) =>
                  setDraftInputs((prev) => ({ ...prev, [draftKey]: value }))
                }
                onUpdateSetting={handleUpdateSetting}
                t={t}
              />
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
