/**
 * @file API Studio Tier 2 Trusted Host 前端插件入口（TypeScript + React 19 JSX）。
 * @implementation 注册主工作台 Surface（api-studio，支持全屏路由）、命令面板命令（open-studio）与低噪音 status-bar Mock 状态徽章；组装极简顶栏、可折叠侧栏、跨模式常驻多标签栏、单标签页子视图栏（调试 | 文档预览 | Mock）、可拖拽分割的请求/响应区与底部状态栏。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  Columns2,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Play,
  Plus,
  Radio,
  Rows2,
  Webhook,
  X,
} from 'lucide-react';
import type {
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { PLUGIN_ID } from '../shared/types.js';
import { BottomBar } from './components/BottomBar.js';
import { DesignView } from './components/DesignView.js';
import { DocView } from './components/DocView.js';
import { EndpointMockView } from './components/EndpointMockView.js';
import { StudioModals } from './components/Modals.js';
import { RequestEditor } from './components/RequestEditor.js';
import { ResponseViewer } from './components/ResponseViewer.js';
import { SchemaEditorView } from './components/SchemaEditorView.js';
import { formatShortMethod, Sidebar } from './components/Sidebar.js';
import { TopBar } from './components/TopBar.js';
import { TryItDrawer } from './components/TryItDrawer.js';
import { createHostUiKit } from './components/ui-types.js';
import { createTranslator } from './i18n.js';
import {
  createApiStudioStore,
  type ApiStudioStoreController,
  type EndpointSubView,
} from './store.js';
import { stylesText } from './styles/index.js';
import { clearPluginHostTooltip, HostTooltip, setPluginHostTooltip } from './host-tooltip.js';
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
  setPluginHostTooltip(sdk);
  cleanupStyles = injectStyles();
  const storeController = createApiStudioStore(sdk);
  activeStore = storeController;
  const { actions, useStore } = storeController;
  const ui = createHostUiKit(sdk);
  const openStudioSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'api-studio',
      resourceKey: 'api-studio',
      title: 'API Studio',
    });
  };
  /* ── 1. Low-noise Status Bar Slot ── */
  function MockStatusSlot({ projectId }: PluginSlotRenderProps): React.ReactElement {
    const store = useStore(projectId);
    const t = createTranslator(store.locale);
    if (store.mock.running) {
      const runningTitle = t('mockStatusTooltip')
        .replace('{url}', store.mock.baseUrl ?? '')
        .replace('{count}', String(store.mock.routeCount));
      return (
        <HostTooltip content={runningTitle}>
          <button
            type="button"
            className="as-scope as-status-pill"
            data-running="true"
            onClick={openStudioSurface}
          >
            <span className="as-mock-dot" aria-hidden="true" />
            <span>API · Mock :{store.mock.port}</span>
          </button>
        </HostTooltip>
      );
    }
    return (
      <HostTooltip content={t('openStudioTooltip')}>
        <button
          type="button"
          className="as-scope as-status-pill"
          data-running="false"
          onClick={openStudioSurface}
        >
          <Webhook size={11} aria-hidden="true" />
          <span>{t('appTitle')}</span>
        </button>
      </HostTooltip>
    );
  }
  /* ── 2. Main API Studio Surface ── */
  function ApiStudioSurface({ projectId }: PluginSurfaceRenderProps): React.ReactElement {
    const store = useStore(projectId);
    const t = createTranslator(store.locale);
    const [focusSearchSeq, setFocusSearchSeq] = useState(0);
    const splitContainerRef = useRef<HTMLDivElement | null>(null);
    const dragCleanupRef = useRef<(() => void) | null>(null);
    const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const subModeRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    useEffect(() => {
      return () => {
        dragCleanupRef.current?.();
      };
    }, []);
    const activeTab = store.tabs.find((tab) => tab.tabId === store.activeTabId) ?? store.tabs[0];
    const activeSchemaTab = store.activeSchemaTabId
      ? (store.schemaTabs.find((st) => st.tabId === store.activeSchemaTabId) ?? null)
      : null;
    const triggerFocusSearch = useCallback(() => {
      if (store.sidebarCollapsed) {
        actions.toggleSidebar();
      }
      setFocusSearchSeq((seq) => seq + 1);
    }, [store.sidebarCollapsed]);
    const handleRootKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLDivElement>) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          e.stopPropagation();
          triggerFocusSearch();
        }
      },
      [triggerFocusSearch],
    );
    const handleSplitterPointerDown = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        const container = splitContainerRef.current;
        if (!container) return;
        e.preventDefault();
        const rect = container.getBoundingClientRect();
        const isHorizontal = store.splitDirection === 'horizontal';
        const onMove = (ev: PointerEvent) => {
          if (isHorizontal) {
            if (rect.width <= 0) return;
            actions.setSplitRatio((ev.clientX - rect.left) / rect.width);
          } else {
            if (rect.height <= 0) return;
            actions.setSplitRatio((ev.clientY - rect.top) / rect.height);
          }
        };
        const cleanup = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', cleanup);
          window.removeEventListener('pointercancel', cleanup);
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          if (dragCleanupRef.current === cleanup) {
            dragCleanupRef.current = null;
          }
        };
        dragCleanupRef.current?.();
        dragCleanupRef.current = cleanup;
        document.body.style.cursor = isHorizontal ? 'col-resize' : 'row-resize';
        document.body.style.userSelect = 'none';
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', cleanup);
        window.addEventListener('pointercancel', cleanup);
      },
      [store.splitDirection],
    );
    const handleSplitterKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLDivElement>) => {
        const isHorizontal = store.splitDirection === 'horizontal';
        if ((isHorizontal && e.key === 'ArrowLeft') || (!isHorizontal && e.key === 'ArrowUp')) {
          e.preventDefault();
          actions.setSplitRatio(store.splitRatio - 0.05);
        } else if (
          (isHorizontal && e.key === 'ArrowRight') ||
          (!isHorizontal && e.key === 'ArrowDown')
        ) {
          e.preventDefault();
          actions.setSplitRatio(store.splitRatio + 0.05);
        } else if (e.key === 'Home') {
          e.preventDefault();
          actions.setSplitRatio(0.5);
        }
      },
      [store.splitDirection, store.splitRatio],
    );
    if (!activeTab && !activeSchemaTab) {
      return (
        <div role="group" className="as-scope as-root" tabIndex={-1} onKeyDown={handleRootKeyDown}>
          <TopBar
            store={store}
            actions={actions}
            sdk={sdk}
            t={t}
            onFocusSearch={triggerFocusSearch}
          />
          <div className="as-empty" style={{ flex: 1 }}>
            <ui.Button size="sm" onClick={() => actions.openScratchTab()}>
              + {t('newBtn')}
            </ui.Button>
          </div>
          <BottomBar store={store} activeTab={undefined} actions={actions} sdk={sdk} t={t} />
        </div>
      );
    }
    const subViewTabs: ReadonlyArray<{
      id: EndpointSubView;
      label: string;
      icon: React.ReactElement;
    }> = [
      { id: 'debug', label: t('subViewDebug'), icon: <Play size={12} aria-hidden="true" /> },
      { id: 'design', label: t('subViewDesign'), icon: <PenTool size={12} aria-hidden="true" /> },
      { id: 'doc', label: t('subViewDoc'), icon: <BookOpen size={12} aria-hidden="true" /> },
      { id: 'mock', label: t('subViewMock'), icon: <Radio size={12} aria-hidden="true" /> },
    ];
    const firstPanePct = `${(store.splitRatio * 100).toFixed(2)}%`;
    const secondPanePct = `${((1 - store.splitRatio) * 100).toFixed(2)}%`;
    return (
      <div role="group" className="as-scope as-root" tabIndex={-1} onKeyDown={handleRootKeyDown}>
        <TopBar
          store={store}
          actions={actions}
          sdk={sdk}
          t={t}
          onFocusSearch={triggerFocusSearch}
        />
        {store.error && (
          <div className="as-diag-banner" role="alert">
            <span>{store.error}</span>
          </div>
        )}
        <div className="as-body">
          <Sidebar store={store} actions={actions} ui={ui} t={t} focusSearchSeq={focusSearchSeq} />
          <main className="as-main">
            {/* Persistent Multi-Tab Bar */}
            <div
              className="as-tabbar"
              role="tablist"
              aria-label="Open Requests"
              onKeyDown={(e) => {
                const idx = store.tabs.findIndex((item) => item.tabId === store.activeTabId);
                if (idx < 0 || store.tabs.length <= 1) return;
                let nextIdx = -1;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % store.tabs.length;
                else if (e.key === 'ArrowLeft')
                  nextIdx = (idx - 1 + store.tabs.length) % store.tabs.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = store.tabs.length - 1;
                if (nextIdx >= 0) {
                  e.preventDefault();
                  const nextTab = store.tabs[nextIdx];
                  if (nextTab) {
                    actions.selectTab(nextTab.tabId);
                    tabBtnRefs.current[nextTab.tabId]?.focus();
                  }
                }
              }}
            >
              {store.tabs.map((tab) => {
                const isActive = !activeSchemaTab && tab.tabId === store.activeTabId;
                return (
                  <div key={tab.tabId} className="as-req-tab" data-active={isActive}>
                    <button
                      ref={(el) => {
                        tabBtnRefs.current[tab.tabId] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      className="as-req-tab-select"
                      onClick={() => actions.selectTab(tab.tabId)}
                    >
                      <span className="as-method-text" data-method={tab.endpoint.method}>
                        {formatShortMethod(tab.endpoint.method)}
                      </span>
                      <span className="as-tree-label">
                        {tab.endpoint.name || t('unsavedRequest')}
                      </span>
                      {tab.dirty && (
                        <HostTooltip content="Unsaved changes">
                          <span className="as-dirty-dot" />
                        </HostTooltip>
                      )}
                    </button>
                    <button
                      type="button"
                      className="as-tab-close-btn"
                      aria-label={`Close ${tab.endpoint.name}`}
                      onClick={() => actions.closeTab(tab.tabId)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
              {store.schemaTabs.map((sTab) => {
                const isActive = activeSchemaTab?.tabId === sTab.tabId;
                return (
                  <div key={sTab.tabId} className="as-req-tab" data-active={isActive}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      className="as-req-tab-select"
                      onClick={() => actions.selectSchemaTab(sTab.tabId)}
                    >
                      <Box size={11} aria-hidden="true" className="as-schema-tab-icon" />
                      <span className="as-tree-label font-mono">{sTab.model.name || 'Model'}</span>
                      {sTab.dirty && (
                        <HostTooltip content="Unsaved changes">
                          <span className="as-dirty-dot" />
                        </HostTooltip>
                      )}
                    </button>
                    <button
                      type="button"
                      className="as-tab-close-btn"
                      aria-label={`Close ${sTab.model.name}`}
                      onClick={() => actions.closeSchemaTab(sTab.tabId)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
              <HostTooltip content="New Scratch Request">
                <button
                  type="button"
                  className="as-icon-btn"
                  style={{ height: 24, padding: '0 6px', marginBottom: 3 }}
                  aria-label="New Scratch Request"
                  onClick={() => actions.openScratchTab({ name: t('unsavedRequest') })}
                >
                  <Plus size={12} />
                </button>
              </HostTooltip>
            </div>

            {/* Per-Endpoint Sub-View Switcher (调试 | 文档预览 | Mock) */}
            {!store.batchRun && !activeSchemaTab && (
              <div className="as-submode-bar">
                <div
                  className="as-submode-tabs"
                  role="tablist"
                  aria-label={t('workspaceModeLabel')}
                  onKeyDown={(e) => {
                    const order: EndpointSubView[] = ['debug', 'design', 'doc', 'mock'];
                    const idx = order.indexOf(activeTab.subView);
                    let next: EndpointSubView | null = null;
                    if (e.key === 'ArrowRight') next = order[(idx + 1) % order.length] ?? null;
                    else if (e.key === 'ArrowLeft')
                      next = order[(idx - 1 + order.length) % order.length] ?? null;
                    else if (e.key === 'Home') next = order[0] ?? null;
                    else if (e.key === 'End') next = order[order.length - 1] ?? null;
                    if (next) {
                      e.preventDefault();
                      actions.setTabSubView(activeTab.tabId, next);
                      subModeRefs.current[next]?.focus();
                    }
                  }}
                >
                  {subViewTabs.map((item) => {
                    const selected = activeTab.subView === item.id;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          subModeRefs.current[item.id] = el;
                        }}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        className="as-submode-btn"
                        data-active={selected}
                        onClick={() => actions.setTabSubView(activeTab.tabId, item.id)}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="as-submode-actions">
                  {activeTab.subView === 'doc' && (
                    <HostTooltip content={t('tryItOut')}>
                      <button
                        type="button"
                        className="as-icon-btn"
                        style={{ height: 24, fontSize: 12 }}
                        data-active={store.tryItDrawerOpen}
                        onClick={() => actions.toggleTryItDrawer()}
                        aria-label={t('tryItOut')}
                        aria-pressed={store.tryItDrawerOpen}
                      >
                        {store.tryItDrawerOpen ? (
                          <PanelRightClose size={12} aria-hidden="true" />
                        ) : (
                          <PanelRightOpen size={12} aria-hidden="true" />
                        )}
                        <span>{t('tryItOut')}</span>
                      </button>
                    </HostTooltip>
                  )}

                  {activeTab.subView === 'debug' && (
                    <HostTooltip
                      content={
                        store.splitDirection === 'vertical'
                          ? t('splitHorizontal')
                          : t('splitVertical')
                      }
                    >
                      <button
                        type="button"
                        className="as-icon-btn"
                        style={{ height: 24, padding: '0 6px' }}
                        onClick={actions.toggleSplitDirection}
                        aria-label="Toggle Split Layout"
                      >
                        {store.splitDirection === 'vertical' ? (
                          <Columns2 size={12} aria-hidden="true" />
                        ) : (
                          <Rows2 size={12} aria-hidden="true" />
                        )}
                      </button>
                    </HostTooltip>
                  )}
                </div>
              </div>
            )}

            {/* Active View Body */}
            {activeSchemaTab && !store.batchRun ? (
              <SchemaEditorView
                store={store}
                activeSchemaTab={activeSchemaTab}
                actions={actions}
                sdk={sdk}
                ui={ui}
                t={t}
              />
            ) : activeTab.subView === 'design' && !store.batchRun ? (
              <DesignView
                store={store}
                activeTab={activeTab}
                actions={actions}
                sdk={sdk}
                ui={ui}
                t={t}
              />
            ) : activeTab.subView === 'doc' && !store.batchRun ? (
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
                  <TryItDrawer activeTab={activeTab} actions={actions} sdk={sdk} ui={ui} t={t} />
                )}
              </div>
            ) : activeTab.subView === 'mock' && !store.batchRun ? (
              <EndpointMockView
                store={store}
                activeTab={activeTab}
                actions={actions}
                sdk={sdk}
                ui={ui}
                t={t}
              />
            ) : (
              <div
                ref={splitContainerRef}
                className="as-workspace-split"
                data-dir={store.splitDirection}
              >
                <div
                  className="as-split-pane"
                  style={{ flexBasis: firstPanePct, flexGrow: 0, flexShrink: 0 }}
                >
                  <RequestEditor
                    store={store}
                    activeTab={activeTab}
                    actions={actions}
                    sdk={sdk}
                    ui={ui}
                    t={t}
                  />
                </div>
                <HostTooltip content={t('splitResetTooltip')}>
                  <div
                    role="separator"
                    tabIndex={0}
                    aria-orientation={
                      store.splitDirection === 'horizontal' ? 'vertical' : 'horizontal'
                    }
                    aria-valuenow={Math.round(store.splitRatio * 100)}
                    aria-valuemin={20}
                    aria-valuemax={80}
                    aria-label="Resize request and response panes"
                    className="as-split-handle"
                    data-dir={store.splitDirection}
                    onPointerDown={handleSplitterPointerDown}
                    onDoubleClick={() => actions.setSplitRatio(0.5)}
                    onKeyDown={handleSplitterKeyDown}
                  >
                    <span className="as-split-grip" aria-hidden="true" />
                  </div>
                </HostTooltip>
                <div
                  className="as-split-pane"
                  style={{ flexBasis: secondPanePct, flexGrow: 1, flexShrink: 1 }}
                >
                  <ResponseViewer
                    store={store}
                    activeTab={activeTab}
                    actions={actions}
                    sdk={sdk}
                    ui={ui}
                    t={t}
                  />
                </div>
              </div>
            )}
          </main>
        </div>

        <BottomBar store={store} activeTab={activeTab} actions={actions} sdk={sdk} t={t} />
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
    titleZh: 'API 工作台：打开接口调试台',
    description: 'Debug HTTP endpoints, API docs, and local mock servers',
    descriptionZh: '调试 HTTP 接口、管理文档与本地 Mock 服务',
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
  clearPluginHostTooltip();
  activeStore?.dispose();
  activeStore = null;
  cleanupStyles?.();
  cleanupStyles = null;
}
