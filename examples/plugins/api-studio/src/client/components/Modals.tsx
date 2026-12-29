/**
 * @file 路由并装配 API Studio 弹窗套件与统一键盘焦点/Escape 生命周期。
 * @implementation 将环境管理、Spec/cURL 导入、API Hub、集合导出、Mock Server、WebSocket/SSE 与设置弹窗委托给 modals/ 下独立 SRP 组件。
 * @updated 2026-12-26T19:52:00-08:00
 */
import React, { useCallback, useEffect, useRef } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { X } from 'lucide-react';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { CookieManagerModal } from './CookieManagerModal.js';
import { DatasetRunModal } from './DatasetRunModal.js';
import { LoadTestModal } from './LoadTestModal.js';
import { ScopeDefaultsModal } from './ScopeDefaultsModal.js';
import { SseModalContent } from './SseModal.js';
import { WebSocketModalContent } from './WebSocketModal.js';
import { EnvModal } from './modals/EnvModal.js';
import { ExportCollectionModal } from './modals/ExportCollectionModal.js';
import { ImportHubModal } from './modals/ImportHubModal.js';
import { ImportSpecModal } from './modals/ImportSpecModal.js';
import { MockServerModal } from './modals/MockServerModal.js';
import { SettingsModal } from './modals/SettingsModal.js';

interface ModalsProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function StudioModals({
  store,
  actions,
  sdk,
  ui,
  t,
}: ModalsProps): React.ReactElement | null {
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

  const closeModal = useCallback(() => {
    actions.setActiveModal(null);
  }, [actions]);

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
        onClose={closeModal}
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
        onClose={closeModal}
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
        onClose={closeModal}
      />
    );
  }

  const renderModalShell = (title: string, children: React.ReactNode, wide = false) => (
    <div
      role="presentation"
      className="as-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') closeModal();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className={wide ? 'as-modal as-modal--wide' : 'as-modal'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="as-modal-header">
          <span>{title}</span>
          <button
            type="button"
            className="as-icon-btn"
            onClick={closeModal}
            aria-label={t('close')}
          >
            <X size={13} />
          </button>
        </div>
        <div className="as-modal-body">{children}</div>
      </div>
    </div>
  );

  const shared = { store, actions, sdk, ui, t, close: closeModal, renderModalShell };

  if (store.activeModal === 'env') return <EnvModal {...shared} />;
  if (store.activeModal === 'import-curl' || store.activeModal === 'import-spec') {
    return <ImportSpecModal {...shared} />;
  }
  if (store.activeModal === 'import-hub') return <ImportHubModal {...shared} />;
  if (store.activeModal === 'export-collection') return <ExportCollectionModal {...shared} />;
  if (store.activeModal === 'mock') return <MockServerModal {...shared} />;
  if (store.activeModal === 'ws') {
    return renderModalShell(
      t('wsModalTitle'),
      <WebSocketModalContent store={store} actions={actions} sdk={sdk} ui={ui} t={t} />,
    );
  }
  if (store.activeModal === 'sse') {
    return renderModalShell(
      t('sseModalTitle'),
      <SseModalContent store={store} actions={actions} sdk={sdk} ui={ui} t={t} />,
    );
  }
  return <SettingsModal {...shared} />;
}
