/**
 * @file WorkbenchShell 左侧活动栏与可拖拽 ide-sidebar 区域组件。
 * @implementation 支持纵向 roving tabindex 键盘导航、通过 hidden={!navState.sidebarOpen} 保活挂载以及拖拽调整宽度。
 * @updated 2026-12-26T06:58:00-08:00
 */
import {
  type KeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useRef,
} from 'react';
import { useUiTranslation } from '@/i18n';
import { resolvePluginIcon } from '@/app/plugins/icons';
import type { RegisteredPluginSlotItem } from '@/app/plugins/host-sdk/slot-registry';
import {
  buildSlotItemKey,
  workbenchNavigationStore,
  type WorkbenchNavigationSnapshot,
} from '../workbench-navigation-store';
import {
  bindButtonMapRef,
  encodeWorkbenchDomIdSegment,
  moveRovingIndex,
  readSlotBadge,
  renderWorkbenchSlotItems,
  resolveSlotLabel,
  startWindowPointerResize,
} from './shell-helpers';
import { AppTooltip } from '@components/ui/tooltip';

export interface WorkbenchSidebarProps {
  readonly idPrefix: string;
  readonly projectId: string | null;
  readonly navState: WorkbenchNavigationSnapshot;
  readonly sidebarItems: readonly RegisteredPluginSlotItem[];
  readonly activeSidebarKey: string | null;
  readonly activeResizeCleanupRef: MutableRefObject<(() => void) | null>;
  readonly onDisablePlugin: (pluginId: string) => void;
}

export function WorkbenchSidebar({
  idPrefix,
  projectId,
  navState,
  sidebarItems,
  activeSidebarKey,
  activeResizeCleanupRef,
  onDisablePlugin,
}: WorkbenchSidebarProps) {
  const { t } = useUiTranslation('plugins');
  const activityRefs = useRef(new Map<string, HTMLButtonElement>());
  const activeSidebarItem = sidebarItems.find(
    (item) => buildSlotItemKey(item.pluginId, item.id) === activeSidebarKey,
  );

  const handleActivityKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const idx = sidebarItems.findIndex(
        (item) => buildSlotItemKey(item.pluginId, item.id) === activeSidebarKey,
      );
      const nextIdx = moveRovingIndex(Math.max(idx, 0), sidebarItems.length, event.key, 'vertical');
      if (nextIdx === null) return;
      const nextItem = sidebarItems[nextIdx];
      if (!nextItem) return;
      event.preventDefault();
      const nextKey = buildSlotItemKey(nextItem.pluginId, nextItem.id);
      workbenchNavigationStore.setActiveSidebarKey(nextKey);
      activityRefs.current.get(nextKey)?.focus();
    },
    [sidebarItems, activeSidebarKey],
  );

  const handleSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const startX = event.clientX;
      const startWidth = navState.sidebarWidthPx;
      startWindowPointerResize(activeResizeCleanupRef, event, (moveEvent) => {
        workbenchNavigationStore.setSidebarWidth(startWidth + (moveEvent.clientX - startX));
      });
    },
    [activeResizeCleanupRef, navState.sidebarWidthPx],
  );

  return (
    <>
      <nav
        className="wb-activity-bar"
        role="tablist"
        aria-orientation="vertical"
        aria-label={t('workbench.activityBar')}
        onKeyDown={handleActivityKeyDown}
      >
        {sidebarItems.map((item) => {
          const key = buildSlotItemKey(item.pluginId, item.id);
          const selected = navState.sidebarOpen && key === activeSidebarKey;
          const label = resolveSlotLabel(item);
          const Icon = resolvePluginIcon(item.icon ?? 'puzzle');
          const badge = readSlotBadge(item);
          const encodedKey = encodeWorkbenchDomIdSegment(key);
          return (
            <AppTooltip key={key} content={label} side="right">
              <button
                ref={bindButtonMapRef(activityRefs.current, key)}
                type="button"
                role="tab"
                id={`${idPrefix}-sidebar-tab-${encodedKey}`}
                aria-controls={`${idPrefix}-sidebar-panel-${encodedKey}`}
                aria-selected={selected}
                aria-label={label}

                tabIndex={key === activeSidebarKey ? 0 : -1}
                className="wb-activity-btn"
                onClick={() => {
                  if (selected) {
                    workbenchNavigationStore.setSidebarOpen(false);
                  } else {
                    workbenchNavigationStore.setActiveSidebarKey(key);
                  }
                }}
              >
                <Icon className="size-4" aria-hidden="true" />
                {badge ? (
                  <span className="wb-activity-badge" aria-hidden="true">
                    {badge}
                  </span>
                ) : null}
              </button>
            </AppTooltip>
          );
        })}
      </nav>

      <aside
        className="wb-sidebar"
        data-plugin-slot="ide-sidebar"
        aria-label={t('workbench.sidebarRegion')}
        hidden={!navState.sidebarOpen}
        style={{ width: `${navState.sidebarWidthPx}px` }}
      >
        <div className="wb-sidebar-header">
          <span className="wb-sidebar-title">
            {activeSidebarItem ? resolveSlotLabel(activeSidebarItem) : t('workbench.sidebarRegion')}
          </span>
        </div>
        <div className="wb-sidebar-content">
          {sidebarItems.length === 0 ? (
            <div className="wb-empty-state" role="status">
              <p className="wb-empty-text">{t('workbench.emptySidebar')}</p>
            </div>
          ) : (
            renderWorkbenchSlotItems({
              items: sidebarItems,
              slotId: 'ide-sidebar',
              activeKey: activeSidebarKey,
              panelPrefix: `${idPrefix}-sidebar`,
              projectId,
              onDisablePlugin,
            })
          )}
        </div>
      </aside>
      {navState.sidebarOpen ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('workbench.resizeSidebar')}
          className="wb-resize-v"
          onPointerDown={handleSidebarResize}
        />
      ) : null}
    </>
  );
}
