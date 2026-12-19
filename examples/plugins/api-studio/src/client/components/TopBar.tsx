/**
 * @file 渲染 API Studio 紧凑单行顶栏（适配 700px 窄分屏不换行）。
 * @implementation 包含侧栏折叠按钮、API Studio 标题、「文档 / 调试」双模式切换、带加密锁的环境切换器、统一「+ 导入 ▾」下拉菜单、分栏/在线运行抽屉开关、Mock 开关与设置按钮。
 * @updated 2026-12-19T01:33:00-08:00
 */
import React, { useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  BookOpen,
  ChevronDown,
  CloudDownload,
  Columns2,
  FileCode2,
  FolderSearch,
  Globe,
  Library,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Activity,
  PlugZap,
  Plus,
  Radio,
  Rows2,
  Settings,
  Terminal,
} from 'lucide-react';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';

interface TopBarProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  t: (key: StudioMessageKey) => string;
}

export function TopBar({ store, actions, sdk, t }: TopBarProps): React.ReactElement {
  const [importOpen, setImportOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const importTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!importOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setImportOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setImportOpen(false);
        importTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [importOpen]);

  const activeEnv = store.environments.find((e) => e.id === store.activeEnvId) ?? null;
  const hasSecrets = Boolean(activeEnv?.variables.some((v) => v.secret && v.hasSecret));

  const handleScanWorkspace = async () => {
    setImportOpen(false);
    setBusyAction(true);
    try {
      const res = await actions.scanWorkspace();
      sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSyncApifox = async () => {
    setImportOpen(false);
    if (!store.apifox.projectId || !store.apifox.hasToken) {
      actions.setActiveModal('settings');
      sdk.ui.toast({
        message: 'Configure Apifox Project ID and Access Token first.',
        tone: 'info',
      });
      return;
    }
    setBusyAction(true);
    try {
      const res = await actions.syncApifox();
      sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <header className="as-topbar">
      <div className="as-topbar-group">
        <button
          type="button"
          className="as-icon-btn"
          onClick={actions.toggleSidebar}
          title={store.sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          aria-label="Toggle Sidebar"
        >
          {store.sidebarCollapsed ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
        </button>

        <span className="as-brand">
          <Globe size={14} aria-hidden="true" />
          <span>{t('appTitle')}</span>
        </span>

        {/* Doc / Debug Dual-Mode Switcher */}
        <div className="as-mode-switch" role="group" aria-label={t('workspaceModeLabel')}>
          <button
            type="button"
            className="as-mode-btn"
            data-active={store.viewMode === 'doc'}
            aria-pressed={store.viewMode === 'doc'}
            onClick={() => actions.setViewMode('doc')}
          >
            <BookOpen size={11} aria-hidden="true" />
            <span>{t('modeDoc')}</span>
          </button>
          <button
            type="button"
            className="as-mode-btn"
            data-active={store.viewMode === 'debug'}
            aria-pressed={store.viewMode === 'debug'}
            onClick={() => actions.setViewMode('debug')}
          >
            <Play size={11} aria-hidden="true" />
            <span>{t('modeDebug')}</span>
          </button>
        </div>
      </div>

      <div className="as-topbar-group">
        {/* Environment Selector with Encrypted Lock Indicator */}
        <button
          type="button"
          className="as-icon-btn"
          onClick={() => actions.setActiveModal('env')}
          title={t('manageEnvs')}
          aria-label={t('manageEnvs')}
          data-active={hasSecrets}
        >
          <Lock size={12} aria-hidden="true" />
        </button>
        <select
          aria-label="Active Environment"
          className="as-env-select"
          value={store.activeEnvId ?? ''}
          onChange={(e) => {
            if (e.target.value === '__manage__') {
              actions.setActiveModal('env');
              return;
            }
            void actions.setActiveEnv(e.target.value || null);
          }}
        >
          <option value="">{t('noEnv')}</option>
          {store.environments.map((env) => (
            <option key={env.id} value={env.id}>
              {env.name}
            </option>
          ))}
          <option value="__manage__">{t('manageEnvs')}</option>
        </select>

        {/* Unified "+ Import ▾" Dropdown */}
        <div className="as-dropdown-wrap" ref={menuRef}>
          <button
            ref={importTriggerRef}
            type="button"
            className="as-icon-btn"
            disabled={busyAction}
            onClick={() => setImportOpen((v) => !v)}
            aria-expanded={importOpen}
            aria-haspopup="menu"
          >
            <Plus size={12} aria-hidden="true" />
            <span>{t('importBtn')}</span>
            <ChevronDown size={11} aria-hidden="true" />
          </button>

          {importOpen && (
            <div className="as-dropdown-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setImportOpen(false);
                  importTriggerRef.current?.focus();
                  actions.setActiveModal('import-curl');
                }}
              >
                <Terminal size={13} aria-hidden="true" />
                <span>{t('importCurl')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setImportOpen(false);
                  importTriggerRef.current?.focus();
                  actions.setActiveModal('import-spec');
                }}
              >
                <FileCode2 size={13} aria-hidden="true" />
                <span>{t('importSpec')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setImportOpen(false);
                  importTriggerRef.current?.focus();
                  actions.setActiveModal('import-hub');
                }}
              >
                <Library size={13} aria-hidden="true" />
                <span>{t('importHub')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => void handleScanWorkspace()}
              >
                <FolderSearch size={13} aria-hidden="true" />
                <span>{t('scanWorkspace')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => void handleSyncApifox()}
              >
                <CloudDownload size={13} aria-hidden="true" />
                <span>{t('syncApifox')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Mode-specific layout control: Try-It-Out Drawer in Doc mode, Split Direction in Debug mode */}
        {store.viewMode === 'doc' ? (
          <button
            type="button"
            className="as-icon-btn"
            data-active={store.tryItDrawerOpen}
            onClick={() => actions.toggleTryItDrawer()}
            title={t('tryItOut')}
            aria-label={t('tryItOut')}
            aria-pressed={store.tryItDrawerOpen}
          >
            {store.tryItDrawerOpen ? (
              <PanelRightClose size={13} aria-hidden="true" />
            ) : (
              <PanelRightOpen size={13} aria-hidden="true" />
            )}
            <span>{t('tryItOut')}</span>
          </button>
        ) : (
          <button
            type="button"
            className="as-icon-btn"
            onClick={actions.toggleSplitDirection}
            title={
              store.splitDirection === 'vertical' ? t('splitHorizontal') : t('splitVertical')
            }
            aria-label="Toggle Split Layout"
          >
            {store.splitDirection === 'vertical' ? (
              <Columns2 size={13} aria-hidden="true" />
            ) : (
              <Rows2 size={13} aria-hidden="true" />
            )}
          </button>
        )}

        {/* WebSocket Real-Time Workbench Button */}
        <button
          type="button"
          className="as-icon-btn"
          data-ws={store.ws.status}
          onClick={() => actions.setActiveModal('ws')}
          title={t('wsModalTitle')}
          aria-label={t('wsModalTitle')}
        >
          <PlugZap size={12} aria-hidden="true" />
          <span>{t('wsBtn')}</span>
        </button>

        {/* SSE Live Stream Workbench Button */}
        <button
          type="button"
          className="as-icon-btn"
          data-sse={store.sse.status}
          onClick={() => actions.setActiveModal('sse')}
          title={t('sseModalTitle')}
          aria-label={t('sseModalTitle')}
        >
          <Activity size={12} aria-hidden="true" />
          <span>{t('sseBtn')}</span>
        </button>

        {/* Mock Server Status Button */}
        <button
          type="button"
          className="as-icon-btn"
          data-mock={store.mock.running ? 'running' : 'idle'}
          onClick={() => actions.setActiveModal('mock')}
          title={store.mock.running ? `${store.mock.baseUrl}` : t('mockModalTitle')}
        >
          <Radio size={12} aria-hidden="true" />
          <span>{store.mock.running ? `:${store.mock.port}` : t('mockOff')}</span>
        </button>

        {/* Settings */}
        <button
          type="button"
          className="as-icon-btn"
          onClick={() => actions.setActiveModal('settings')}
          title={t('settings')}
          aria-label={t('settings')}
        >
          <Settings size={13} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
