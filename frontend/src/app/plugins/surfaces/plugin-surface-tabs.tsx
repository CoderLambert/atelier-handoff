/**
 * @file 渲染 Tier 2 插件打开的多标签工作区 Surface 容器。
 * @implementation 订阅 PluginSurfaceRegistry 与活跃项目，符合 WAI-ARIA tablist/tabpanel 关联与键盘 roving tabIndex 导航；对已打开标签使用 hidden 保活保留局部滚动与状态；仅在焦点真实位于容器内时于全部标签关闭后恢复先前焦点或回落至主区域。
 * @updated 2026-12-17T23:00:00+08:00
 */
import {
  type ComponentType,
  type FocusEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from 'react';
import { X } from 'lucide-react';
import type { PluginSurfaceRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { PluginErrorBoundary } from '../slots/plugin-error-boundary';
import { pluginSurfaceRegistry } from './surface-store';

export interface PluginSurfaceTabsProps {
  readonly projectId?: string | null;
  readonly className?: string;
}

export function shouldRestoreSurfaceFocus(
  container: { contains(node: Node | null): boolean } | null,
  activeElement: Node | null,
): boolean {
  return Boolean(container && activeElement && container.contains(activeElement));
}

export function PluginSurfaceTabs({ projectId, className }: PluginSurfaceTabsProps) {
  const { t } = useUiTranslation('plugins');
  const idPrefix = useId();
  const snapshot = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    pluginSurfaceRegistry.getSnapshot,
    pluginSurfaceRegistry.getSnapshot,
  );
  const registryProjectId = useSyncExternalStore(
    trustedPluginRegistry.subscribeActiveProject,
    trustedPluginRegistry.getActiveProjectId,
    trustedPluginRegistry.getActiveProjectId,
  );
  const updatePreference = useUpdatePluginPreference();
  const resolvedProjectId = projectId !== undefined ? projectId : registryProjectId;
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLElement | null>(null);
  const tabButtonRefs = useRef(new Map<string, HTMLButtonElement>());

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

  return (
    <section
      ref={containerRef}
      aria-label={t('surface.regionLabel')}
      onFocusCapture={handleFocusCapture}
      className={cn(
        'flex min-h-48 max-h-[45%] shrink-0 flex-col border-t border-border/80 bg-background',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/30 px-2 py-1">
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
              <button
                key={tab.key}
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
                className={cn(
                  'max-w-56 shrink-0 truncate rounded-md border px-2.5 py-1 text-left text-xs font-medium',
                  selected
                    ? 'border-border bg-background text-foreground shadow-xs'
                    : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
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
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('surface.closeTab', { title: activeTab.title })}
            onClick={() => pluginSurfaceRegistry.closeTab(activeTab.key)}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {snapshot.tabs.length > 1 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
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
          ComponentType<PluginSurfaceRenderProps> | undefined;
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
    </section>
  );
}
