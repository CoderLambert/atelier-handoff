/**
 * @file Code Explorer IDE 左侧 Extensions 扩展管理面板组件。
 * @implementation 协调扩展快照与操作 hooks（extensions-sidebar/）、筛选控制栏、按分类呈现的上下文操作条（LSP/代码片段/Vim）、扩展卡片（含片段包直达管理入口）与自定义 LSP/日志弹窗。
 * @updated 2026-12-30T02:18:00-08:00
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AtelierHostSDK,
  CustomLspServerConfig,
  EditorExtensionScope,
  PluginSlotRenderProps,
} from '@atelier/plugin-sdk';
import { CustomLspModal } from './CustomLspModal';
import { LspLogsModal } from './LspLogsModal';
import { ExtensionCard } from './extensions/ExtensionCard';
import {
  filterExtensionItems,
  isPluginMessageKey,
  type ExtensionFilterTab,
} from './extensions/model';
import { ExtensionsControls } from './extensions-sidebar/ExtensionsControls';
import { useExtensionsActions } from './extensions-sidebar/useExtensionsActions';
import { useExtensionsSnapshot } from './extensions-sidebar/useExtensionsSnapshot';
import { PLUGIN_I18N_DICTIONARIES, usePluginI18n } from './i18n';
import { PLUGIN_ID } from './types';

export { filterExtensionItems, type ExtensionFilterTab };

interface ExtensionsSidebarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
}

export function ExtensionsSidebar({ projectId, sdk }: ExtensionsSidebarProps) {
  const { locale, t } = usePluginI18n();
  const dict = PLUGIN_I18N_DICTIONARIES[locale];
  const [query, setQuery] = useState<string>('');
  const [filterTab, setFilterTab] = useState<ExtensionFilterTab>('all');
  const [scope, setScope] = useState<EditorExtensionScope>('global');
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

  const resolveManifestText = useCallback(
    (key: string): string => (isPluginMessageKey(key, dict) ? t(key) : key),
    [dict, t],
  );

  // If projectId becomes unavailable, fall back to global scope cleanly.
  useEffect(() => {
    if (!projectId && scope === 'project') {
      setScope('global');
    }
  }, [projectId, scope]);

  // Clear per-project UI state on project switch and unsaved setting drafts on scope switch.
  useEffect(() => {
    setConfirmUninstallId(null);
    setExpandedSettingsId(null);
    setDraftInputs({});
  }, [projectId]);

  useEffect(() => {
    setDraftInputs({});
  }, [scope]);

  const { extApi, snapshot, loading, error, vimModeEnabled, loadSnapshot, applyUpdatedItem } =
    useExtensionsSnapshot({ sdk, projectId, t });

  const items = useMemo(() => snapshot?.items ?? [], [snapshot?.items]);

  const {
    busyIds,
    copiedHintId,
    installingSince,
    nowMs,
    handleCopyInstallHint,
    handleSetEnabled,
    handleUpdateSetting,
    handleInstall,
    handleUninstall,
    handleRestart,
  } = useExtensionsActions({
    sdk,
    extApi,
    projectId,
    scope,
    items,
    applyUpdatedItem,
    resolveManifestText,
    setDraftInputs,
    setConfirmUninstallId,
    t,
  });

  const enabledCount = useMemo(() => items.filter((item) => item.effectiveEnabled).length, [items]);
  const filteredItems = useMemo(
    () => filterExtensionItems(items, query, filterTab, resolveManifestText),
    [filterTab, items, query, resolveManifestText],
  );

  if (!extApi) {
    return (
      <div className="ce-ext-sidebar" data-plugin-id={PLUGIN_ID}>
        <div className="ce-ext-empty">{t('extensions.unavailable')}</div>
      </div>
    );
  }

  const openSnippetStudio = extApi.openSnippetStudio
    ? (packId?: string) => extApi.openSnippetStudio?.(packId ? { packId } : undefined)
    : undefined;

  return (
    <div className="ce-ext-sidebar" data-plugin-id={PLUGIN_ID}>
      <ExtensionsControls
        enabledCount={enabledCount}
        totalCount={items.length}
        projectId={projectId}
        scope={scope}
        query={query}
        filterTab={filterTab}
        canOpenSnippetStudio={Boolean(openSnippetStudio)}
        canAddCustomLsp={Boolean(extApi.upsertCustomLsp)}
        onOpenSnippetStudio={() => openSnippetStudio?.()}
        onAddCustomLsp={() => {
          setEditingCustomServer(null);
          setCustomModalOpen(true);
        }}
        onRefresh={() => void loadSnapshot()}
        onScopeChange={setScope}
        onQueryChange={setQuery}
        onFilterTabChange={setFilterTab}
        t={t}
      />

      <div className="ce-ext-list">
        {filterTab === 'lsp' && extApi.upsertCustomLsp && (
          <div
            className="ce-ext-context-bar"
            role="region"
            aria-label={t('extensions.addCustomLsp')}
          >
            <span className="ce-ext-context-text">{t('extensions.lspContextHint')}</span>
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-context-btn"
              onClick={() => {
                setEditingCustomServer(null);
                setCustomModalOpen(true);
              }}
            >
              {t('extensions.addLspShort')}
            </button>
          </div>
        )}
        {filterTab === 'snippets' && openSnippetStudio && (
          <div
            className="ce-ext-context-bar"
            role="region"
            aria-label={t('extensions.openSnippetStudio')}
          >
            <span className="ce-ext-context-text">{t('extensions.snippetsContextHint')}</span>
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-context-btn"
              onClick={() => openSnippetStudio()}
            >
              {t('extensions.openStudioShort')}
            </button>
          </div>
        )}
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
                onOpenSnippetStudio={openSnippetStudio}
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
