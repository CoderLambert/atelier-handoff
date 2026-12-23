/**
 * @file 渲染指定 UI 槽位（composer-toolbar / status-bar / sidebar-section / bottom-drawer）中已注册的全部 Tier 2 插件贡献点。
 * @implementation 订阅 TrustedPluginContributionRegistry 与 PluginLayoutStore：为 sidebar-section 提供可折叠手风琴容器、为 bottom-drawer 提供支持 bottom/right/left 三区停靠（快捷键拖拽/把手直拖/快捷切换按钮）、定向尺寸拖拽、最大化与关闭的统一面板，并在 status-bar 右侧提供一键开关插件面板入口。
 * @updated 2026-12-19T21:11:00+08:00
 */
import {
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useSyncExternalStore,
} from 'react';
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  X,
} from 'lucide-react';
import type { PluginSlotId, PluginSlotRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { pluginSurfaceRegistry } from '../surfaces/surface-store';
import { startPluginDockDragGesture } from './plugin-dock-drag';
import { PluginErrorBoundary } from './plugin-error-boundary';
import { pluginLayoutStore, type PluginDockPosition } from './plugin-layout-store';

export interface PluginSlotHostProps {
  readonly slotId: PluginSlotId;
  readonly projectId?: string | null;
  readonly dockPosition?: PluginDockPosition;
  readonly className?: string;
}

function renderDockPositionIcon(position: PluginDockPosition) {
  if (position === 'right') return <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />;
  if (position === 'left') return <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />;
  return <PanelBottom className="h-3.5 w-3.5" aria-hidden="true" />;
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
  const isSideDock = effectiveDock === 'left' || effectiveDock === 'right';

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
    const activeItem =
      items.find((item) => `${item.pluginId}:${item.id}` === layout.activeDrawerKey) ?? items[0];
    if (!activeItem) return null;
    const ActiveContribution = activeItem.render as ComponentType<PluginSlotRenderProps>;
    const activeTitle = activeItem.title ?? activeItem.id;

    const resizeHandle = (
      <div
        role="separator"
        aria-orientation={isSideDock ? 'vertical' : 'horizontal'}
        aria-label={isSideDock ? t('surface.resizeHandleHorizontal') : t('surface.resizeHandle')}
        onPointerDown={handleResizePointerDown}
        className={cn(
          'hover:bg-primary/25 shrink-0 transition-colors',
          isSideDock ? 'h-full w-1.5 cursor-col-resize' : 'h-1.5 w-full cursor-row-resize',
        )}
      />
    );

    const isMaximized = layout.bottomDockMaximized;
    const containerStyle = isMaximized
      ? undefined
      : isSideDock
        ? { width: `${layout.sideDockWidthPx}px` }
        : { height: `${layout.bottomDockHeightPx}px` };

    return (
      <section
        data-plugin-slot="bottom-drawer"
        data-plugin-dock-position={effectiveDock}
        data-plugin-dock-maximized={isMaximized ? 'true' : 'false'}
        aria-label={t('dock.drawerRegion')}
        style={containerStyle}
        className={cn(
          'border-border/80 bg-background flex shrink-0 text-xs',
          isMaximized
            ? 'absolute inset-0 z-20 h-full w-full flex-col'
            : cn(
                effectiveDock === 'bottom' && 'min-h-44 max-h-[80vh] flex-col border-t',
                effectiveDock === 'right' && 'h-full min-w-72 max-w-[78vw] flex-row border-l',
                effectiveDock === 'left' && 'h-full min-w-72 max-w-[78vw] flex-row border-r',
                className,
              ),
        )}
      >
        {!isMaximized && effectiveDock !== 'left' ? resizeHandle : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div
            onPointerDown={(event) => {
              startPluginDockDragGesture(event, { label: activeTitle, requireModifier: true });
            }}
            className="border-border/70 bg-muted/35 flex items-center justify-between gap-2 border-b px-2 py-1"
          >
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <button
                type="button"
                data-plugin-dock-handle="true"
                title={t('dock.dragHint')}
                aria-label={t('dock.dragHint')}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  startPluginDockDragGesture(event, {
                    label: activeTitle,
                    requireModifier: false,
                  });
                }}
                className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md transition-colors active:cursor-grabbing"
              >
                <GripVertical className="size-3.5" aria-hidden="true" />
              </button>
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
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                title={t('dock.cyclePosition')}
                aria-label={t('dock.cyclePosition')}
                onClick={() => pluginLayoutStore.cycleDockPosition()}
              >
                {renderDockPositionIcon(effectiveDock)}
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={
                  layout.bottomDockMaximized ? t('surface.restore') : t('surface.maximize')
                }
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
        </div>
        {!isMaximized && effectiveDock === 'left' ? resizeHandle : null}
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
            {renderDockPositionIcon(effectiveDock)}
            <span>{t('dock.openPanels')}</span>
          </Button>
        ) : null}
      </div>
    );
  }

  if (slotId === 'terminal-sidebar') {
    if (items.length === 0) return null;
    const collapsed = layout.collapsedSidebarSections['host:terminal-sidebar'] === true;
    return (
      <aside
        data-plugin-slot="terminal-sidebar"
        aria-label={t('terminal.sidebarRegion')}
        className={cn(
          'border-border/70 bg-muted/20 hidden shrink-0 flex-col border-r text-xs md:flex',
          collapsed ? 'w-8' : 'w-56 max-w-[38%]',
          className,
        )}
      >
        <div className="border-border/60 flex items-center justify-between gap-1 border-b px-1.5 py-1">
          {!collapsed ? (
            <span className="text-muted-foreground truncate pl-1 text-[11px] font-medium">
              {items.length === 1
                ? (items[0]?.title ?? t('terminal.sidebarTitle'))
                : t('terminal.sidebarTitle')}
            </span>
          ) : null}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-expanded={!collapsed}
            aria-label={t('terminal.toggleSidebar')}
            onClick={() => pluginLayoutStore.toggleSidebarSection('host:terminal-sidebar')}
          >
            {collapsed ? (
              <ChevronRight className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            )}
          </Button>
        </div>
        {!collapsed ? (
          <div className="divide-border/50 min-h-0 flex-1 space-y-2 divide-y overflow-y-auto p-2">
            {items.map((item) => {
              const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
              return (
                <div
                  key={`${item.pluginId}:${item.id}`}
                  data-plugin-id={item.pluginId}
                  data-plugin-slot-item={item.id}
                  className="min-w-0"
                >
                  <PluginErrorBoundary
                    pluginId={item.pluginId}
                    compact={false}
                    onDisablePlugin={handleDisablePlugin}
                  >
                    <Contribution
                      pluginId={item.pluginId}
                      slotId="terminal-sidebar"
                      contributionId={item.id}
                      projectId={resolvedProjectId}
                    />
                  </PluginErrorBoundary>
                </div>
              );
            })}
          </div>
        ) : null}
      </aside>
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
