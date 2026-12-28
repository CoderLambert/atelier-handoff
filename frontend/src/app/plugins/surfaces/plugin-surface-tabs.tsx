/**
 * @file 渲染 Tier 2 插件打开的多标签工作区 Surface 容器。
 * @implementation 订阅 PluginSurfaceRegistry、PluginLayoutStore 与活跃项目，管理焦点恢复、定向拖拽调尺寸与 tabpanel 保活渲染，顶栏委托给 PluginSurfaceTabBar。
 * @updated 2026-12-26T06:48:00-08:00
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
import type { PluginSurfaceRenderProps } from '@shared/plugins';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { PluginErrorBoundary } from '../slots/plugin-error-boundary';
import { pluginLayoutStore, type PluginDockPosition } from '../slots/plugin-layout-store';
import { PluginSurfaceTabBar } from './plugin-surface-tab-bar';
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

export function PluginSurfaceTabs({ projectId, dockPosition, className }: PluginSurfaceTabsProps) {
  const { t } = useUiTranslation('plugins');
  const idPrefix = useId();
  const snapshot = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    pluginSurfaceRegistry.getDockSnapshot,
    pluginSurfaceRegistry.getDockSnapshot,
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
      if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
      else if (event.key === 'ArrowLeft')
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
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
        <PluginSurfaceTabBar
          idPrefix={idPrefix}
          tabs={snapshot.tabs}
          activeTab={activeTab}
          effectiveDock={effectiveDock}
          isMaximized={isMaximized}
          tabButtonRefs={tabButtonRefs}
          onTabKeyDown={handleTabKeyDown}
        />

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
