/**
 * @file 渲染指定 UI 槽位（composer-toolbar / status-bar / sidebar-section / bottom-drawer）中已注册的全部 Tier 2 插件贡献点。
 * @implementation 订阅 TrustedPluginContributionRegistry 与 PluginLayoutStore：为 sidebar-section 提供可折叠手风琴容器、为 bottom-drawer 提供统一可切换标签/可拖拽高度/可最大化/可关闭的底部抽屉（与多标签 Surface 互斥不重叠），并在 status-bar 右侧提供一键开关插件面板入口。
 * @updated 2026-12-18T13:15:00+08:00
 */
import {
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useSyncExternalStore,
} from 'react';
import { ChevronDown, ChevronRight, Maximize2, Minimize2, PanelBottom, X } from 'lucide-react';
import type { PluginSlotId, PluginSlotRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { pluginSurfaceRegistry } from '../surfaces/surface-store';
import { PluginErrorBoundary } from './plugin-error-boundary';
import { pluginLayoutStore } from './plugin-layout-store';

export interface PluginSlotHostProps {
  readonly slotId: PluginSlotId;
  readonly projectId?: string | null;
  readonly className?: string;
}

export function PluginSlotHost({ slotId, projectId, className }: PluginSlotHostProps) {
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
      const startY = event.clientY;
      const startHeight = layout.bottomDockHeightPx;
      const onMove = (moveEvent: PointerEvent) => {
        pluginLayoutStore.setBottomDockHeight(startHeight + (startY - moveEvent.clientY));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [layout.bottomDockHeightPx],
  );

  if (slotId === 'bottom-drawer') {
    if (items.length === 0 || !layout.bottomDrawerOpen || surfaceSnapshot.tabs.length > 0) {
      return null;
    }
    const activeItem =
      items.find((item) => `${item.pluginId}:${item.id}` === layout.activeDrawerKey) ?? items[0];
    if (!activeItem) return null;
    const ActiveContribution = activeItem.render as ComponentType<PluginSlotRenderProps>;

    return (
      <section
        data-plugin-slot="bottom-drawer"
        aria-label={t('dock.drawerRegion')}
        style={
          layout.bottomDockMaximized
            ? { height: '72vh' }
            : { height: `${layout.bottomDockHeightPx}px` }
        }
        className={cn(
          'border-border/80 bg-background flex min-h-44 max-h-[80vh] shrink-0 flex-col border-t text-xs',
          className,
        )}
      >
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('surface.resizeHandle')}
          onPointerDown={handleResizePointerDown}
          className="hover:bg-primary/25 h-1.5 w-full shrink-0 cursor-row-resize transition-colors"
        />
        <div className="border-border/70 bg-muted/35 flex items-center justify-between gap-2 border-b px-2.5 py-1">
          <div
            role="tablist"
            aria-label={t('dock.drawerTabs')}
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          >
            {items.map((item) => {
              const key = `${item.pluginId}:${item.id}`;
              const selected = key === `${activeItem.pluginId}:${activeItem.id}`;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => pluginLayoutStore.setActiveDrawerKey(key)}
                  className={cn(
                    'max-w-52 shrink-0 truncate rounded-md border px-2.5 py-1 text-left text-xs font-medium transition-colors',
                    selected
                      ? 'border-border bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground border-transparent',
                  )}
                >
                  {item.title ?? item.id}
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={layout.bottomDockMaximized ? t('surface.restore') : t('surface.maximize')}
              onClick={() => pluginLayoutStore.toggleBottomDockMaximized()}
            >
              {layout.bottomDockMaximized ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t('dock.closeDrawer')}
              onClick={() => pluginLayoutStore.closeBottomDrawer()}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div
          key={`${activeItem.pluginId}:${activeItem.id}`}
          data-plugin-id={activeItem.pluginId}
          data-plugin-slot-item={activeItem.id}
          className="min-h-0 flex-1 overflow-auto p-3"
        >
          <PluginErrorBoundary
            pluginId={activeItem.pluginId}
            compact={false}
            onDisablePlugin={handleDisablePlugin}
          >
            <ActiveContribution
              pluginId={activeItem.pluginId}
              slotId="bottom-drawer"
              contributionId={activeItem.id}
              projectId={resolvedProjectId}
            />
          </PluginErrorBoundary>
        </div>
      </section>
    );
  }

  if (slotId === 'sidebar-section') {
    if (items.length === 0) return null;
    return (
      <div
        data-plugin-slot="sidebar-section"
        className={cn(
          'border-border/60 flex max-h-72 shrink-0 flex-col divide-y divide-border/50 overflow-y-auto border-t text-xs',
          className,
        )}
      >
        {items.map((item) => {
          const sectionKey = `${item.pluginId}:${item.id}`;
          const collapsed = layout.collapsedSidebarSections[sectionKey] === true;
          const sectionTitle = item.title ?? item.id;
          const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
          return (
            <div
              key={sectionKey}
              data-plugin-id={item.pluginId}
              data-plugin-slot-item={item.id}
              className="flex min-w-0 flex-col"
            >
              <button
                type="button"
                aria-expanded={!collapsed}
                aria-label={t('sidebar.toggleSection', { title: sectionTitle })}
                onClick={() => pluginLayoutStore.toggleSidebarSection(sectionKey)}
                className="text-muted-foreground hover:bg-accent/50 hover:text-foreground flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors"
              >
                {collapsed ? (
                  <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{sectionTitle}</span>
              </button>
              {!collapsed ? (
                <div className="px-2 pb-2">
                  <PluginErrorBoundary
                    pluginId={item.pluginId}
                    compact={false}
                    onDisablePlugin={handleDisablePlugin}
                  >
                    <Contribution
                      pluginId={item.pluginId}
                      slotId="sidebar-section"
                      contributionId={item.id}
                      projectId={resolvedProjectId}
                    />
                  </PluginErrorBoundary>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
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
            <PanelBottom className="size-3.5" aria-hidden="true" />
            <span>{t('dock.openPanels')}</span>
          </Button>
        ) : null}
      </div>
    );
  }

  if (items.length === 0) return null;

  return (
    <div data-plugin-slot={slotId} className={cn('flex flex-wrap items-center gap-1.5', className)}>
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
