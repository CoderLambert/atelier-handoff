/**
 * @file 渲染 API Studio 极简紧凑顶栏（对标 Apifox 顶部工作区壳层）。
 * @implementation 保留品牌标题、快捷搜索触发器（⌘K/Ctrl+K）、统一「+ 导入 ▾」菜单、最右侧带加密锁的环境切换器与设置入口；将文档/调试切换下沉至单标签页子视图栏与底部状态栏。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { StudioSelect } from './StudioSelect.js';
import React, { useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ChevronDown,
  CloudDownload,
  FileCode2,
  FolderSearch,
  Globe,
  Library,
  Lock,
  Plus,
  Search,
  Settings,
  Terminal,
} from 'lucide-react';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import { HostTooltip } from '../host-tooltip.js';

interface TopBarProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  t: (key: StudioMessageKey) => string;
  onFocusSearch?: () => void;
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

export function TopBar({ store, actions, sdk, t, onFocusSearch }: TopBarProps): React.ReactElement {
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
  const shortcutLabel = isMacPlatform() ? '⌘K' : 'Ctrl+K';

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
        <span className="as-brand">
          <Globe size={14} aria-hidden="true" />
          <span>{t('appTitle')}</span>
        </span>

        {onFocusSearch && (
          <HostTooltip content={`${t('quickSearchHint')} (${shortcutLabel})`}>
            <button type="button" className="as-topbar-search-pill" onClick={onFocusSearch}>
              <Search size={12} aria-hidden="true" />
              <span>{t('quickSearchHint')}</span>
              <kbd className="as-kbd-hint" aria-hidden="true">
                {shortcutLabel}
              </kbd>
            </button>
          </HostTooltip>
        )}
      </div>

      <div className="as-topbar-group">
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

        {/* Right-aligned Environment Selector with Encrypted Lock Indicator */}
        <div className="as-env-capsule">
          <HostTooltip content={t('manageEnvs')}>
            <button
              type="button"
              className="as-env-lock-btn"
              onClick={() => actions.setActiveModal('env')}
              aria-label={t('manageEnvs')}
              data-active={hasSecrets}
            >
              <Lock size={12} aria-hidden="true" />
            </button>
          </HostTooltip>
          <StudioSelect
            size="xs"
            align="right"
            ariaLabel="Active Environment"
            value={store.activeEnvId ?? ''}
            options={[
              { value: '', label: t('noEnv') },
              ...store.environments.map((env) => ({
                value: env.id,
                label: env.name,
                badge: env.variables.length > 0 ? String(env.variables.length) : undefined,
              })),
              { value: '__manage__', label: t('manageEnvs') },
            ]}
            onChange={(val) => {
              if (val === '__manage__') {
                actions.setActiveModal('env');
                return;
              }
              void actions.setActiveEnv(val || null);
            }}
          />
        </div>

        {/* Settings */}
        <HostTooltip content={t('settings')}>
          <button
            type="button"
            className="as-icon-btn"
            onClick={() => actions.setActiveModal('settings')}
            aria-label={t('settings')}
          >
            <Settings size={13} aria-hidden="true" />
          </button>
        </HostTooltip>
      </div>
    </header>
  );
}
