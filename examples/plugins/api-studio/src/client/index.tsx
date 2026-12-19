/**
 * @file API Studio Tier 2 Trusted Host 前端插件入口（TypeScript + React 19 JSX）。
 * @implementation 注册主工作台 Surface（api-studio，支持分屏）、命令面板命令（open-studio）与低噪音 status-bar Mock 状态徽章（仅在本地 Mock 运行中时高亮显示），注入作用域隔离样式、作用域内 Ctrl+K/⌘K 快捷搜索并组装三栏 V2 工作台 UI。
 * @updated 2026-12-18T23:48:00-08:00
 */
import React, { useCallback, useState } from 'react';
import { Webhook } from 'lucide-react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostCodeViewerProps,
  AtelierHostSchemaViewerProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  AtelierHostSwitchProps,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { PLUGIN_ID } from '../shared/types.js';
import { DocView } from './components/DocView.js';
import { StudioModals } from './components/Modals.js';
import { RequestEditor } from './components/RequestEditor.js';
import { ResponseViewer } from './components/ResponseViewer.js';
import { Sidebar } from './components/Sidebar.js';
import { TopBar } from './components/TopBar.js';
import { TryItDrawer } from './components/TryItDrawer.js';
import type { HostUiKit } from './components/ui-types.js';
import { createTranslator } from './i18n.js';
import { createApiStudioStore, type ApiStudioStoreController } from './store.js';
import stylesText from './styles.css';

const STYLE_ATTR = 'data-atelier-plugin';

let cleanupStyles: (() => void) | null = null;
let activeStore: ApiStudioStoreController | null = null;

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector<HTMLStyleElement>(selector);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  } else {
    styleEl.textContent = stylesText;
  }
  return () => {
    const existing = document.head.querySelector<HTMLStyleElement>(selector);
    if (existing) existing.remove();
  };
}

export function activate(sdk: AtelierHostSDK): () => void {
  cleanupStyles = injectStyles();
  const storeController = createApiStudioStore(sdk);
  activeStore = storeController;
  const { actions, useStore } = storeController;

  const ui: HostUiKit = {
    Button: sdk.ui.components.Button as React.ComponentType<AtelierHostButtonProps>,
    Badge: sdk.ui.components.Badge as React.ComponentType<AtelierHostBadgeProps>,
    Input: sdk.ui.components.Input as React.ComponentType<AtelierHostInputProps>,
    Switch: sdk.ui.components.Switch as React.ComponentType<AtelierHostSwitchProps>,
    CodeViewer: sdk.ui.components.CodeViewer as React.ComponentType<AtelierHostCodeViewerProps>,
    SchemaViewer: sdk.ui.components.SchemaViewer as React.ComponentType<AtelierHostSchemaViewerProps>,
  };

  const openStudioSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'api-studio',
      resourceKey: 'api-studio',
      title: 'API Studio',
    });
  };

  /* ── 1. Low-noise Status Bar Slot (Minimal entry when idle; highlighted while Mock Server is running) ── */
  function MockStatusSlot({ projectId }: PluginSlotRenderProps): React.ReactElement {
    const store = useStore(projectId);
    const t = createTranslator(store.locale);
    if (store.mock.running) {
      const runningTitle = t('mockStatusTooltip')
        .replace('{url}', store.mock.baseUrl ?? '')
        .replace('{count}', String(store.mock.routeCount));
      return (
        <button
          type="button"
          className="as-scope as-status-pill"
          data-running="true"
          onClick={openStudioSurface}
          title={runningTitle}
        >
          <span className="as-mock-dot" aria-hidden="true" />
          <span>API · Mock :{store.mock.port}</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        className="as-scope as-status-pill"
        data-running="false"
        onClick={openStudioSurface}
        title={t('openStudioTooltip')}
      >
        <Webhook size={11} aria-hidden="true" />
        <span>{t('appTitle')}</span>
      </button>
    );
  }

  /* ── 2. Main API Studio Surface (V2 Three-Pane Layout) ── */
  function ApiStudioSurface({ projectId }: PluginSurfaceRenderProps): React.ReactElement {
    const store = useStore(projectId);
    const t = createTranslator(store.locale);
    const [focusSearchSeq, setFocusSearchSeq] = useState(0);
    const activeTab =
      store.tabs.find((tab) => tab.tabId === store.activeTabId) ?? store.tabs[0];

    const handleRootKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLDivElement>) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          e.stopPropagation();
          if (store.sidebarCollapsed) {
            actions.toggleSidebar();
          }
          setFocusSearchSeq((seq) => seq + 1);
        }
      },
      [store.sidebarCollapsed],
    );

    if (!activeTab) {
      return (
        <div className="as-scope as-root" tabIndex={-1} onKeyDown={handleRootKeyDown}>
          <TopBar store={store} actions={actions} sdk={sdk} t={t} />
          <div className="as-empty" style={{ flex: 1 }}>
            <ui.Button size="sm" onClick={() => actions.openScratchTab()}>
              + {t('newBtn')}
            </ui.Button>
          </div>
        </div>
      );
    }

    return (
      <div className="as-scope as-root" tabIndex={-1} onKeyDown={handleRootKeyDown}>
        <TopBar store={store} actions={actions} sdk={sdk} t={t} />

        {store.error && (
          <div className="as-diag-banner" role="alert">
            <span>{store.error}</span>
          </div>
        )}

        <div className="as-body">
          <Sidebar
            store={store}
            actions={actions}
            ui={ui}
            t={t}
            focusSearchSeq={focusSearchSeq}
          />

          <main className="as-main">
            {store.viewMode === 'doc' && !store.batchRun ? (
              <div className="as-doc-layout">
                <DocView
                  store={store}
                  activeTab={activeTab}
                  actions={actions}
                  sdk={sdk}
                  ui={ui}
                  t={t}
                />
                {store.tryItDrawerOpen && (
                  <TryItDrawer
                    activeTab={activeTab}
                    actions={actions}
                    sdk={sdk}
                    ui={ui}
                    t={t}
                  />
                )}
              </div>
            ) : (
              <div className="as-workspace-split" data-dir={store.splitDirection}>
                <RequestEditor
                  store={store}
                  activeTab={activeTab}
                  actions={actions}
                  ui={ui}
                  t={t}
                />
                <ResponseViewer
                  store={store}
                  activeTab={activeTab}
                  actions={actions}
                  sdk={sdk}
                  ui={ui}
                  t={t}
                />
              </div>
            )}
          </main>
        </div>

        <StudioModals store={store} actions={actions} sdk={sdk} ui={ui} t={t} />
      </div>
    );
  }

  sdk.ui.registerSlot({
    id: 'api-studio-mock-status',
    slot: 'status-bar',
    title: 'API Studio Mock Status',
    order: 28,
    render: MockStatusSlot,
  });

  sdk.ui.registerSurface({
    id: 'api-studio',
    title: 'API Studio',
    icon: 'webhook',
    singleton: true,
    render: ApiStudioSurface,
  });

  sdk.ui.registerCommand({
    id: 'open-studio',
    title: 'API Studio: Open API Workbench',
    run: () => openStudioSurface(),
  });

  return () => {
    storeController.dispose();
    if (activeStore === storeController) activeStore = null;
    cleanupStyles?.();
    cleanupStyles = null;
  };
}

export function deactivate(): void {
  activeStore?.dispose();
  activeStore = null;
  cleanupStyles?.();
  cleanupStyles = null;
}
