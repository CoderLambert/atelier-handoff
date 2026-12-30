/**
 * @file 侧栏项目/集合切换器浮层组件，支持切换当前集合、快速运行/默认配置/导出/二次确认删除以及新建项目或打开 API Hub。
 * @implementation 从 Sidebar.tsx 拆分的单一职责子组件，保持原有类名、ARIA 语义与键盘/点击交互 100% 等价。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Globe,
  Layers,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { ApiCollection } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../../store.js';
import { HostTooltip } from '../../host-tooltip.js';

interface SidebarProjectSwitcherProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  t: (key: StudioMessageKey) => string;
  activeCollection: ApiCollection | null;
  switcherOpen: boolean;
  pendingDeleteColId: string | null;
  switcherWrapRef: React.RefObject<HTMLDivElement | null>;
  switcherTriggerRef: React.RefObject<HTMLButtonElement | null>;
  onToggleOpen: () => void;
  onClose: () => void;
  onSetPendingDeleteColId: (id: string | null) => void;
  onStartNewCollection: () => void;
}

export function SidebarProjectSwitcher({
  store,
  actions,
  t,
  activeCollection,
  switcherOpen,
  pendingDeleteColId,
  switcherWrapRef,
  switcherTriggerRef,
  onToggleOpen,
  onClose,
  onSetPendingDeleteColId,
  onStartNewCollection,
}: SidebarProjectSwitcherProps): React.ReactElement {
  return (
    <div className="as-project-switcher" ref={switcherWrapRef}>
      <HostTooltip content={activeCollection ? activeCollection.name : t('projectSwitcherTitle')}>
        <button
          ref={switcherTriggerRef}
          type="button"
          className="as-project-trigger"
          aria-haspopup="menu"
          aria-expanded={switcherOpen}
          onClick={onToggleOpen}
        >
          <Layers size={13} aria-hidden="true" className="as-project-icon" />
          <span className="as-project-name">
            {activeCollection ? activeCollection.name : t('projectSwitcherEmpty')}
          </span>
          {activeCollection && (
            <span className="as-project-count as-tabular">
              {store.collectionEndpointCounts?.[activeCollection.id] ??
                activeCollection.endpoints.length}
            </span>
          )}
          <ChevronDown size={12} aria-hidden="true" className="as-project-chevron" />
        </button>
      </HostTooltip>

      {switcherOpen && (
        <div className="as-project-popover" role="menu" aria-label={t('projectSwitcherTitle')}>
          <div className="as-project-popover-head">
            <span>{t('projectSwitcherTitle')}</span>
            <span className="as-tabular">{store.collections.length}</span>
          </div>

          {store.collections.length === 0 ? (
            <div className="as-project-popover-empty">{t('projectSwitcherEmpty')}</div>
          ) : (
            <div className="as-project-list">
              {store.collections.map((col) => {
                const isActive = col.id === activeCollection?.id;
                const isConfirming = pendingDeleteColId === col.id;
                if (isConfirming) {
                  return (
                    <div key={col.id} className="as-project-delete-confirm">
                      <HostTooltip content={col.name}>
                        <span className="as-project-delete-label">
                          {t('deleteCollectionConfirm')}「{col.name}」?
                        </span>
                      </HostTooltip>
                      <div className="as-project-delete-btns">
                        <button
                          type="button"
                          className="as-project-confirm-btn"
                          onClick={() => {
                            onSetPendingDeleteColId(null);
                            void actions.deleteCollection(col.id);
                          }}
                        >
                          {t('deleteCollectionConfirm')}
                        </button>
                        <button
                          type="button"
                          className="as-project-cancel-btn"
                          onClick={() => onSetPendingDeleteColId(null)}
                        >
                          {t('deleteCollectionCancel')}
                        </button>
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={col.id} className="as-project-item" data-active={isActive}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      className="as-project-item-btn"
                      onClick={() => {
                        actions.selectCollection(col.id);
                        onClose();
                      }}
                    >
                      <span className="as-project-check" aria-hidden="true">
                        {isActive && <Check size={12} />}
                      </span>
                      <HostTooltip content={col.name}>
                        <span className="as-project-item-name">{col.name}</span>
                      </HostTooltip>
                      <span className="as-project-item-count as-tabular">
                        {store.collectionEndpointCounts?.[col.id] ?? col.endpoints.length}
                      </span>
                    </button>
                    <div className="as-project-item-actions">
                      <HostTooltip content={t('runCollection')}>
                        <button
                          type="button"
                          className="as-project-act-btn"
                          aria-label={`${t('runCollection')} ${col.name}`}
                          onClick={() => {
                            onClose();
                            void actions.runCollectionStream(col.id, null);
                          }}
                        >
                          <Play size={11} aria-hidden="true" />
                        </button>
                      </HostTooltip>
                      <HostTooltip content={t('scopeDefaultsBtn')}>
                        <button
                          type="button"
                          className="as-project-act-btn"
                          aria-label={`${t('scopeDefaultsBtn')} ${col.name}`}
                          onClick={() => {
                            onClose();
                            actions.openScopeDefaultsModal({
                              kind: 'collection',
                              collectionId: col.id,
                            });
                          }}
                        >
                          <SlidersHorizontal size={11} aria-hidden="true" />
                        </button>
                      </HostTooltip>
                      <HostTooltip content={t('exportCollection')}>
                        <button
                          type="button"
                          className="as-project-act-btn"
                          aria-label={`${t('exportCollection')} ${col.name}`}
                          onClick={() => {
                            onClose();
                            actions.openExportCollectionModal(col.id);
                          }}
                        >
                          <Download size={11} aria-hidden="true" />
                        </button>
                      </HostTooltip>
                      <HostTooltip content={t('deleteCollection')}>
                        <button
                          type="button"
                          className="as-project-act-btn as-project-act-danger"
                          aria-label={`${t('deleteCollection')} ${col.name}`}
                          onClick={() => onSetPendingDeleteColId(col.id)}
                        >
                          <Trash2 size={11} aria-hidden="true" />
                        </button>
                      </HostTooltip>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="as-project-footer">
            <button
              type="button"
              className="as-project-footer-btn"
              onClick={() => {
                onClose();
                onStartNewCollection();
              }}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{t('newProjectBtn')}</span>
            </button>
            <button
              type="button"
              className="as-project-footer-btn"
              onClick={() => {
                onClose();
                actions.setActiveModal('import-hub');
              }}
            >
              <Globe size={12} aria-hidden="true" />
              <span>API Hub</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
