/**
 * @file 渲染指定 UI 槽位（composer-toolbar / status-bar / sidebar-section / bottom-drawer / terminal-sidebar）中的 Tier 2 插件贡献点。
 * @implementation 订阅 TrustedPluginContributionRegistry 与 PluginLayoutStore，并将 bottom-drawer 与侧栏槽位委托给专用视图组件。
 * @updated 2026-12-26T06:50:00-08:00
 */
import {
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useSyncExternalStore,
} from 'react';
import type { PluginSlotId, PluginSlotRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { pluginSurfaceRegistry } from '../surfaces/surface-store';
import { BottomDrawerSlotView, renderPluginDockPositionIcon } from './bottom-drawer-slot-view';
import { PluginErrorBoundary } from './plugin-error-boundary';
import { pluginLayoutStore, type PluginDockPosition } from './plugin-layout-store';
import { SidebarSectionSlotView, TerminalSidebarSlotView } from './sidebar-slot-views';

export interface PluginSlotHostProps {
  readonly slotId: PluginSlotId;
  readonly projectId?: string | null;
  readonly dockPosition?: PluginDockPosition;
  readonly className?: string;
}

export function PluginSlotHost({
  slotId,
  projectId,
  dockPosition,
  className,
}: PluginSlotHostProps) {
  const { t } = useUiTranslation('plugins');
  const items = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems(slotId),
    () => trustedPluginRegistry.getSlotItems(slotId),
  );
  const bottomDrawerItems = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems('bottom-drawer'),
    () => trustedPluginRegistry.getSlotItems('bottom-drawer'),
  );
  const surfaceSnapshot = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    pluginSurfaceRegistry.getSnapshot,
    pluginSurfaceRegistry.getSnapshot,
  );
  const layout = useSyncExternalStore(
    pluginLayoutStore.subscribe,
    pluginLayoutStore.getSnapshot,
    pluginLayoutStore.getSnapshot,
  );
  const registryProjectId = useSyncExternalStore(
    trustedPluginRegistry.subscribeActiveProject,
    trustedPluginRegistry.getActiveProjectId,
    trustedPluginRegistry.getActiveProjectId,
  );
  const updatePreference = useUpdatePluginPreference();
  const resolvedProjectId = projectId !== undefined ? projectId : registryProjectId;
  const effectiveDock: PluginDockPosition = dockPosition ?? layout.dockPosition;

  const handleDisablePlugin = useCallback(
    (pluginId: string) => {
      updatePreference.mutate({
        pluginId,
        enabled: false,
        ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
      });
    },
    [resolvedProjectId, updatePreference],
  );

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startY = event.clientY;
      const startHeight = layout.bottomDockHeightPx;
      const startWidth = layout.sideDockWidthPx;
      const onMove = (moveEvent: PointerEvent) => {
        if (effectiveDock === 'right') {
          pluginLayoutStore.setSideDockWidth(startWidth + (startX - moveEvent.clientX));
        } else if (effectiveDock === 'left') {
          pluginLayoutStore.setSideDockWidth(startWidth + (moveEvent.clientX - startX));
        } else {
          pluginLayoutStore.setBottomDockHeight(startHeight + (startY - moveEvent.clientY));
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [effectiveDock, layout.bottomDockHeightPx, layout.sideDockWidthPx],
  );

  if (slotId === 'bottom-drawer') {
    if (items.length === 0 || !layout.bottomDrawerOpen || surfaceSnapshot.tabs.length > 0) {
      return null;
    }
    return (
      <BottomDrawerSlotView
        items={items}
        layout={layout}
        effectiveDock={effectiveDock}
        resolvedProjectId={resolvedProjectId}
        className={className}
        onResizePointerDown={handleResizePointerDown}
        onDisablePlugin={handleDisablePlugin}
      />
    );
  }

  if (slotId === 'sidebar-section') {
    return (
      <SidebarSectionSlotView
        items={items}
        layout={layout}
        resolvedProjectId={resolvedProjectId}
        className={className}
        onDisablePlugin={handleDisablePlugin}
      />
    );
  }

  if (slotId === 'status-bar') {
    const hasDrawerToggle = bottomDrawerItems.length > 0;
    if (items.length === 0 && !hasDrawerToggle) return null;
    return (
      <div
        data-plugin-slot="status-bar"
        className={cn(
          'border-border/70 bg-muted/30 flex items-center justify-between gap-2 border-t px-3 py-1 text-xs',
          className,
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {items.map((item) => {
            const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
            return (
              <div
                key={`${item.pluginId}:${item.id}`}
                data-plugin-id={item.pluginId}
                data-plugin-slot-item={item.id}
                className="inline-flex items-center"
              >
                <PluginErrorBoundary
                  pluginId={item.pluginId}
                  compact={true}
                  onDisablePlugin={handleDisablePlugin}
                >
                  <Contribution
                    pluginId={item.pluginId}
                    slotId="status-bar"
                    contributionId={item.id}
                    projectId={resolvedProjectId}
                  />
                </PluginErrorBoundary>
              </div>
            );
          })}
        </div>
        {hasDrawerToggle ? (
          <Button
            type="button"
            size="xs"
            variant={
              layout.bottomDrawerOpen && surfaceSnapshot.tabs.length === 0 ? 'secondary' : 'ghost'
            }
            className="h-6 shrink-0 gap-1 px-2 text-[11px] whitespace-nowrap"
            onClick={() => {
              if (surfaceSnapshot.tabs.length > 0) {
                pluginSurfaceRegistry.closeAllTabs();
                pluginLayoutStore.openBottomDrawer();
              } else {
                pluginLayoutStore.toggleBottomDrawer();
              }
            }}
          >
            {renderPluginDockPositionIcon(effectiveDock)}
            <span>{t('dock.openPanels')}</span>
          </Button>
        ) : null}
      </div>
    );
  }

  if (slotId === 'terminal-sidebar') {
    return (
      <TerminalSidebarSlotView
        items={items}
        layout={layout}
        resolvedProjectId={resolvedProjectId}
        className={className}
        onDisablePlugin={handleDisablePlugin}
      />
    );
  }

  if (items.length === 0) return null;

  const isCompactToolbar = slotId === 'terminal-toolbar';

  return (
    <div
      data-plugin-slot={slotId}
      className={cn(
        'flex items-center gap-1.5',
        isCompactToolbar ? 'shrink-0 flex-nowrap' : 'flex-wrap',
        className,
      )}
    >
      {items.map((item) => {
        const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
        return (
          <div
            key={`${item.pluginId}:${item.id}`}
            data-plugin-id={item.pluginId}
            data-plugin-slot-item={item.id}
            className="inline-flex items-center"
          >
            <PluginErrorBoundary
              pluginId={item.pluginId}
              compact={true}
              onDisablePlugin={handleDisablePlugin}
            >
              <Contribution
                pluginId={item.pluginId}
                slotId={slotId}
                contributionId={item.id}
                projectId={resolvedProjectId}
              />
            </PluginErrorBoundary>
          </div>
        );
      })}
    </div>
  );
}
