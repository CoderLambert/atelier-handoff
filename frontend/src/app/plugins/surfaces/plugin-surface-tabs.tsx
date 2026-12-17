/**
 * @file 渲染 Tier 2 插件打开的多标签工作区 Surface 容器。
 * @implementation 订阅 PluginSurfaceRegistry 与活跃项目，为每个 Surface 包裹 PluginErrorBoundary 与 data-plugin-id 容器，并在全部标签关闭（含停用插件自动关闭）时恢复先前工作区焦点。
 * @updated 2026-12-17T14:40:00+08:00
 */
import { type ComponentType, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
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

export function PluginSurfaceTabs({ projectId, className }: PluginSurfaceTabsProps) {
  const { t } = useUiTranslation('plugins');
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

  useEffect(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      (!containerRef.current || !containerRef.current.contains(active))
    ) {
      previousFocusRef.current = active;
    }

    return pluginSurfaceRegistry.onAllTabsClosed(() => {
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target?.isConnected) {
        requestAnimationFrame(() => {
          if (target.isConnected) {
            target.focus({ preventScroll: true });
          }
        });
      }
    });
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

  const activeTab =
    snapshot.tabs.find((tab) => tab.key === snapshot.activeTabKey) ?? snapshot.tabs[0];
  if (!activeTab) return null;
  const definition = pluginSurfaceRegistry.getDefinition(activeTab.pluginId, activeTab.surfaceId);
  const SurfaceComponent = definition?.render as
    ComponentType<PluginSurfaceRenderProps> | undefined;

  return (
    <section
      ref={containerRef}
      aria-label={t('surface.regionLabel')}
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
          {snapshot.tabs.map((tab) => {
            const selected = tab.key === activeTab.key;
            return (
              <div
                key={tab.key}
                className={cn(
                  'inline-flex max-w-56 shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs',
                  selected
                    ? 'border-border bg-background text-foreground shadow-xs'
                    : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="min-w-0 truncate text-left font-medium"
                  onClick={() => pluginSurfaceRegistry.focusTab(tab.key)}
                >
                  {tab.title}
                </button>
                <button
                  type="button"
                  className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={t('surface.closeTab', { title: tab.title })}
                  onClick={() => pluginSurfaceRegistry.closeTab(tab.key)}
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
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

      <div
        role="tabpanel"
        data-plugin-id={activeTab.pluginId}
        data-plugin-surface={activeTab.surfaceId}
        className="min-h-0 flex-1 overflow-auto p-3"
      >
        {SurfaceComponent ? (
          <PluginErrorBoundary
            key={activeTab.key}
            pluginId={activeTab.pluginId}
            onDisablePlugin={handleDisablePlugin}
          >
            <SurfaceComponent
              pluginId={activeTab.pluginId}
              surfaceId={activeTab.surfaceId}
              resourceKey={activeTab.resourceKey}
              title={activeTab.title}
              params={activeTab.params}
              projectId={resolvedProjectId}
              refreshSeq={activeTab.refreshSeq}
              close={() => pluginSurfaceRegistry.closeTab(activeTab.key)}
            />
          </PluginErrorBoundary>
        ) : null}
      </div>
    </section>
  );
}
