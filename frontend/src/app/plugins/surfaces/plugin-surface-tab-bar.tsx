/**
 * @file 插件多标签 Surface 容器的顶栏与标签条组件。
 * @implementation 渲染拖拽停靠把手、WAI-ARIA tablist 标签项及停靠位切换、最大化与全部关闭操作按钮。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { KeyboardEvent, MutableRefObject } from 'react';
import {
  GripVertical,
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { startPluginDockDragGesture } from '../slots/plugin-dock-drag';
import { pluginLayoutStore, type PluginDockPosition } from '../slots/plugin-layout-store';
import { pluginSurfaceRegistry, type PluginSurfaceTab } from './surface-store';
import { AppTooltip } from '@components/ui/tooltip';

function renderDockPositionIcon(position: PluginDockPosition) {
  if (position === 'right') return <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />;
  if (position === 'left') return <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />;
  return <PanelBottom className="h-3.5 w-3.5" aria-hidden="true" />;
}

export interface PluginSurfaceTabBarProps {
  readonly idPrefix: string;
  readonly tabs: readonly PluginSurfaceTab[];
  readonly activeTab: PluginSurfaceTab;
  readonly effectiveDock: PluginDockPosition;
  readonly isMaximized: boolean;
  readonly tabButtonRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
  readonly onTabKeyDown: (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => void;
}

export function PluginSurfaceTabBar({
  idPrefix,
  tabs,
  activeTab,
  effectiveDock,
  isMaximized,
  tabButtonRefs,
  onTabKeyDown,
}: PluginSurfaceTabBarProps) {
  const { t } = useUiTranslation('plugins');

  return (
    <div
      onPointerDown={(event) => {
        startPluginDockDragGesture(event, { label: activeTab.title, requireModifier: true });
      }}
      className="border-border/70 bg-muted/35 flex items-center justify-between gap-2 border-b px-2 py-1"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <AppTooltip content={t('dock.dragHint')}>
          <button
            type="button"
            data-plugin-dock-handle="true"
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
        </AppTooltip>
        <div
          role="tablist"
          aria-label={t('surface.tabsLabel')}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
          {tabs.map((tab, index) => {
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
                    if (el) tabButtonRefs.current.set(tab.key, el);
                    else tabButtonRefs.current.delete(tab.key);
                  }}
                  id={tabId}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={panelId}
                  tabIndex={selected ? 0 : -1}
                  className="min-w-0 flex-1 truncate py-1 pr-1 pl-2.5 text-left text-xs font-medium"
                  onClick={() => pluginSurfaceRegistry.focusTab(tab.key)}
                  onKeyDown={(event) => onTabKeyDown(event, index)}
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
        <AppTooltip content={t('dock.cyclePosition')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('dock.cyclePosition')}
            onClick={() => pluginLayoutStore.cycleDockPosition()}
          >
            {renderDockPositionIcon(effectiveDock)}
          </Button>
        </AppTooltip>
        <AppTooltip content={isMaximized ? t('surface.restore') : t('surface.maximize')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={isMaximized ? t('surface.restore') : t('surface.maximize')}
            onClick={() => pluginLayoutStore.toggleBottomDockMaximized()}
          >
            {isMaximized ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        </AppTooltip>
        {tabs.length > 1 ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="shrink-0 whitespace-nowrap"
            onClick={() => pluginSurfaceRegistry.closeAllTabs('dock')}
          >
            {t('surface.closeAll')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
