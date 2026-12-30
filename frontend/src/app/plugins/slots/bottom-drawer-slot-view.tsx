/**
 * @file 渲染插件 bottom-drawer 槽位停靠容器（支持底/左/右停靠、拖拽调尺寸与最大化）。
 * @implementation 封装抽屉标签切换、停靠位拖拽把手、定向尺寸调节手柄与错误边界隔离渲染。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { ComponentType, PointerEvent as ReactPointerEvent } from 'react';
import {
  GripVertical,
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  X,
} from 'lucide-react';
import type { PluginSlotRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { RegisteredPluginSlotItem } from '../host-sdk/slot-registry';
import { startPluginDockDragGesture } from './plugin-dock-drag';
import { PluginErrorBoundary } from './plugin-error-boundary';
import {
  pluginLayoutStore,
  type PluginDockPosition,
  type PluginLayoutSnapshot,
} from './plugin-layout-store';
import { AppTooltip } from '@components/ui/tooltip';

export function renderPluginDockPositionIcon(position: PluginDockPosition) {
  if (position === 'right') return <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />;
  if (position === 'left') return <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />;
  return <PanelBottom className="h-3.5 w-3.5" aria-hidden="true" />;
}

export interface BottomDrawerSlotViewProps {
  readonly items: readonly RegisteredPluginSlotItem[];
  readonly layout: PluginLayoutSnapshot;
  readonly effectiveDock: PluginDockPosition;
  readonly resolvedProjectId: string | null;
  readonly className?: string;
  readonly onResizePointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onDisablePlugin: (pluginId: string) => void;
}

export function BottomDrawerSlotView({
  items,
  layout,
  effectiveDock,
  resolvedProjectId,
  className,
  onResizePointerDown,
  onDisablePlugin,
}: BottomDrawerSlotViewProps) {
  const { t } = useUiTranslation('plugins');
  const activeItem =
    items.find((item) => `${item.pluginId}:${item.id}` === layout.activeDrawerKey) ?? items[0];
  if (!activeItem) return null;

  const ActiveContribution = activeItem.render as ComponentType<PluginSlotRenderProps>;
  const activeTitle = activeItem.title ?? activeItem.id;
  const isSideDock = effectiveDock === 'left' || effectiveDock === 'right';
  const isMaximized = layout.bottomDockMaximized;

  const resizeHandle = (
    <div
      role="separator"
      aria-orientation={isSideDock ? 'vertical' : 'horizontal'}
      aria-label={isSideDock ? t('surface.resizeHandleHorizontal') : t('surface.resizeHandle')}
      onPointerDown={onResizePointerDown}
      className={cn(
        'hover:bg-primary/25 shrink-0 transition-colors',
        isSideDock ? 'h-full w-1.5 cursor-col-resize' : 'h-1.5 w-full cursor-row-resize',
      )}
    />
  );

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
            <AppTooltip content={t('dock.dragHint')}>
              <button
                type="button"
                data-plugin-dock-handle="true"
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
            </AppTooltip>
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
            <AppTooltip content={t('dock.cyclePosition')}>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t('dock.cyclePosition')}
                onClick={() => pluginLayoutStore.cycleDockPosition()}
              >
                {renderPluginDockPositionIcon(effectiveDock)}
              </Button>
            </AppTooltip>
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
            onDisablePlugin={onDisablePlugin}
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
