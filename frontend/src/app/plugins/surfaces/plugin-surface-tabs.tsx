/**
 * @file 渲染 Tier 2 插件打开的多标签工作区 Surface 容器。
 * @implementation 订阅 PluginSurfaceRegistry、PluginLayoutStore 与活跃项目，符合 WAI-ARIA tablist/tabpanel 关联与键盘 roving tabIndex 导航；支持 bottom/right/left 三区停靠（Alt/Shift 拖拽标题栏、6点把手直拖或快捷切换按钮）、定向拖拽调尺寸、最大化/还原、单标签内联关闭按钮与全部关闭；对已打开标签使用 hidden 保活保留局部滚动与状态。
 * @updated 2026-12-19T21:11:00+08:00
 */
import {
  type ComponentType,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  GripVertical,
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  X,
} from 'lucide-react';
import type { PluginSurfaceRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { startPluginDockDragGesture } from '../slots/plugin-dock-drag';
import { PluginErrorBoundary } from '../slots/plugin-error-boundary';
import { pluginLayoutStore, type PluginDockPosition } from '../slots/plugin-layout-store';
import { pluginSurfaceRegistry } from './surface-store';

export interface PluginSurfaceTabsProps {
  readonly projectId?: string | null;
  readonly dockPosition?: PluginDockPosition;
  readonly className?: string;
}

export function shouldRestoreSurfaceFocus(
  container: { contains(node: Node | null): boolean } | null,
  activeElement: Node | null,
): boolean {
  return Boolean(container && activeElement && container.contains(activeElement));
}

function renderDockPositionIcon(position: PluginDockPosition) {
  if (position === 'right') return <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />;
  if (position === 'left') return <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />;
  return <PanelBottom className="h-3.5 w-3.5" aria-hidden="true" />;
}

export function PluginSurfaceTabs({
  projectId,
  dockPosition,
  className,
}: PluginSurfaceTabsProps) {
  const { t } = useUiTranslation('plugins');
  const idPrefix = useId();
  const snapshot = useSyncExternalStore(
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
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLElement | null>(null);
  const tabButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    if (snapshot.tabs.length > 0 && layout.bottomDrawerOpen) {
      pluginLayoutStore.closeBottomDrawer();
    }
  }, [snapshot.tabs.length, layout.bottomDrawerOpen]);

  useEffect(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      (!containerRef.current || !containerRef.current.contains(active))
    ) {
      previousFocusRef.current = active;
    }

    return pluginSurfaceRegistry.onAllTabsClosed(() => {
      const focusWasInside = shouldRestoreSurfaceFocus(
        containerRef.current,
        document.activeElement,
      );
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (!focusWasInside) return;

      requestAnimationFrame(() => {
        if (target?.isConnected) {
          target.focus({ preventScroll: true });
          return;
        }
        const main = document.querySelector('main');
        if (main instanceof HTMLElement) {
          if (!main.hasAttribute('tabindex')) {
            main.setAttribute('tabindex', '-1');
          }
          main.focus({ preventScroll: true });
        }
      });
    });
  }, []);

  const handleFocusCapture = useCallback((event: FocusEvent<HTMLElement>) => {
    const related = event.relatedTarget;
    if (
      related instanceof HTMLElement &&
      containerRef.current &&
      !containerRef.current.contains(related)
    ) {
      previousFocusRef.current = related;
    }
  }, []);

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

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      const tabs = snapshot.tabs;
      if (tabs.length <= 1) return;
      let nextIndex = -1;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % tabs.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = tabs.length - 1;
      }
      if (nextIndex < 0) return;
      const nextTab = tabs[nextIndex];
      if (!nextTab) return;
      event.preventDefault();
      pluginSurfaceRegistry.focusTab(nextTab.key);
      tabButtonRefs.current.get(nextTab.key)?.focus();
    },
    [snapshot.tabs],
  );

  const activeIndex = Math.max(
    0,
    snapshot.tabs.findIndex((tab) => tab.key === snapshot.activeTabKey),
  );
  const activeTab = snapshot.tabs[activeIndex];
  if (!activeTab) return null;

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
      ref={containerRef}
      data-plugin-dock-position={effectiveDock}
      data-plugin-dock-maximized={isMaximized ? 'true' : 'false'}
      aria-label={t('surface.regionLabel')}
      onFocusCapture={handleFocusCapture}
      style={containerStyle}
      className={cn(
        'border-border/80 bg-background flex shrink-0',
        isMaximized
          ? 'absolute inset-0 z-20 h-full w-full flex-col'
          : cn(
              effectiveDock === 'bottom' && 'min-h-48 max-h-[80vh] flex-col border-t',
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
            startPluginDockDragGesture(event, { label: activeTab.title, requireModifier: true });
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
                  label: activeTab.title,
                  requireModifier: false,
                });
              }}
              className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md transition-colors active:cursor-grabbing"
            >
              <GripVertical className="size-3.5" aria-hidden="true" />
            </button>
            <div
              role="tablist"
              aria-label={t('surface.tabsLabel')}
              className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
            >
              {snapshot.tabs.map((tab, index) => {
                const selected = tab.key === activeTab.key;
                const tabId = `${idPrefix}-tab-${index}`;
                const panelId = `${idPrefix}-panel-${index}`;
                return (
                  <div
                    key={tab.key}
                    className={cn(
                      'group flex max-w-60 shrink-0 items-center rounded-md border transition-colors',
                      selected
                        ? 'border-border bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground border-transparent',
                    )}
                  >
                    <button
                      ref={(el) => {
                        if (el) {
                          tabButtonRefs.current.set(tab.key, el);
                        } else {
                          tabButtonRefs.current.delete(tab.key);
                        }
                      }}
                      id={tabId}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-controls={panelId}
                      tabIndex={selected ? 0 : -1}
                      className="min-w-0 flex-1 truncate py-1 pr-1 pl-2.5 text-left text-xs font-medium"
                      onClick={() => pluginSurfaceRegistry.focusTab(tab.key)}
                      onKeyDown={(event) => handleTabKeyDown(event, index)}
                      onAuxClick={(event) => {
                        if (event.button === 1) {
                          event.preventDefault();
                          pluginSurfaceRegistry.closeTab(tab.key);
                        }
                      }}
                    >
                      {tab.title}
                    </button>
                    <button
                      type="button"
                      aria-label={t('surface.closeTab', { title: tab.title })}
                      onClick={() => pluginSurfaceRegistry.closeTab(tab.key)}
                      className="text-muted-foreground hover:bg-accent hover:text-foreground mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded-xs transition-colors"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </div>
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
              title={layout.bottomDockMaximized ? t('surface.restore') : t('surface.maximize')}
              aria-label={layout.bottomDockMaximized ? t('surface.restore') : t('surface.maximize')}
              onClick={() => pluginLayoutStore.toggleBottomDockMaximized()}
            >
              {layout.bottomDockMaximized ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>
            {snapshot.tabs.length > 1 ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="shrink-0 whitespace-nowrap"
                onClick={() => pluginSurfaceRegistry.closeAllTabs()}
              >
                {t('surface.closeAll')}
              </Button>
            ) : null}
          </div>
        </div>

        {snapshot.tabs.map((tab, index) => {
          const selected = tab.key === activeTab.key;
          const tabId = `${idPrefix}-tab-${index}`;
          const panelId = `${idPrefix}-panel-${index}`;
          const definition = pluginSurfaceRegistry.getDefinition(tab.pluginId, tab.surfaceId);
          const SurfaceComponent = definition?.render as
            | ComponentType<PluginSurfaceRenderProps>
            | undefined;
          return (
            <div
              key={tab.key}
              id={panelId}
              role="tabpanel"
              aria-labelledby={tabId}
              hidden={!selected}
              data-plugin-id={tab.pluginId}
              data-plugin-surface={tab.surfaceId}
              className={cn('min-h-0 flex-1 overflow-auto p-3', !selected && 'hidden')}
            >
              {SurfaceComponent ? (
                <PluginErrorBoundary pluginId={tab.pluginId} onDisablePlugin={handleDisablePlugin}>
                  <SurfaceComponent
                    pluginId={tab.pluginId}
                    surfaceId={tab.surfaceId}
                    resourceKey={tab.resourceKey}
                    title={tab.title}
                    params={tab.params}
                    projectId={resolvedProjectId}
                    refreshSeq={tab.refreshSeq}
                    close={() => pluginSurfaceRegistry.closeTab(tab.key)}
                  />
                </PluginErrorBoundary>
              ) : null}
            </div>
          );
        })}
      </div>
      {!isMaximized && effectiveDock === 'left' ? resizeHandle : null}
    </section>
  );
}
