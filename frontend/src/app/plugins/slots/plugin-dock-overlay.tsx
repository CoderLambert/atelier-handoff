/**
 * @file 渲染插件面板拖拽停靠时的三区磁吸热区预览层（左/右/底）与跟随光标的浮动 Ghost Pill。
 * @implementation 仅在 PluginLayoutStore.dragState 活跃时渲染，pointer-events-none 不阻挡指针事件；热区在命中时高亮并提示松开停靠或 Esc 取消。
 * @updated 2026-12-18T15:00:00+08:00
 */
import { useSyncExternalStore } from 'react';
import { GripVertical, PanelBottom, PanelLeft, PanelRight } from 'lucide-react';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import {
  pluginLayoutStore,
  SIDE_DOCK_MIN_VIEWPORT_WIDTH,
  type PluginDockPosition,
} from './plugin-layout-store';

export function PluginDockDropOverlay() {
  const { t } = useUiTranslation('plugins');
  const layout = useSyncExternalStore(
    pluginLayoutStore.subscribe,
    pluginLayoutStore.getSnapshot,
    pluginLayoutStore.getSnapshot,
  );
  const drag = layout.dragState;
  if (!drag) return null;

  const isCompactViewport =
    typeof window !== 'undefined' && window.innerWidth < SIDE_DOCK_MIN_VIEWPORT_WIDTH;

  const renderZoneBadge = (target: PluginDockPosition) => {
    if (target === 'left') return t('dock.position.left');
    if (target === 'right') return t('dock.position.right');
    return t('dock.position.bottom');
  };

  return (
    <div
      data-plugin-dock-overlay="true"
      aria-hidden="true"
      className="bg-background/35 pointer-events-none absolute inset-0 z-(--z-fullscreen) backdrop-blur-[1px]"
    >
      {!isCompactViewport ? (
        <>
          <div
            data-dock-zone="left"
            data-dock-active={drag.target === 'left' ? 'true' : 'false'}
            className={cn(
              'absolute top-3 bottom-[31%] left-3 flex w-[24%] max-w-64 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed transition-all duration-150',
              drag.target === 'left'
                ? 'border-primary bg-primary/15 text-primary shadow-sm'
                : 'border-border/80 bg-card/55 text-muted-foreground',
            )}
          >
            <PanelLeft className="size-5" />
            <span className="text-xs font-medium">{t('dock.dropZone.left')}</span>
          </div>

          <div
            data-dock-zone="right"
            data-dock-active={drag.target === 'right' ? 'true' : 'false'}
            className={cn(
              'absolute top-3 right-3 bottom-[31%] flex w-[28%] max-w-72 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed transition-all duration-150',
              drag.target === 'right'
                ? 'border-primary bg-primary/15 text-primary shadow-sm'
                : 'border-border/80 bg-card/55 text-muted-foreground',
            )}
          >
            <PanelRight className="size-5" />
            <span className="text-xs font-medium">{t('dock.dropZone.right')}</span>
          </div>
        </>
      ) : null}

      <div
        data-dock-zone="bottom"
        data-dock-active={drag.target === 'bottom' ? 'true' : 'false'}
        className={cn(
          'absolute right-3 bottom-3 left-3 flex h-[27%] max-h-52 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed transition-all duration-150',
          drag.target === 'bottom'
            ? 'border-primary bg-primary/15 text-primary shadow-sm'
            : 'border-border/80 bg-card/55 text-muted-foreground',
        )}
      >
        <PanelBottom className="size-5" />
        <span className="text-xs font-medium">{t('dock.dropZone.bottom')}</span>
      </div>

      <div className="border-border bg-card/90 text-muted-foreground absolute top-4 left-1/2 -translate-x-1/2 rounded-full border px-3 py-1 text-2xs font-medium shadow-xs">
        {t('dock.dropHint')}
      </div>

      <div
        data-plugin-dock-ghost="true"
        style={{
          left: `${drag.clientX + 14}px`,
          top: `${drag.clientY + 14}px`,
        }}
        className="border-primary/45 bg-card/95 text-foreground fixed z-(--z-command) flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-lg"
      >
        <GripVertical className="text-muted-foreground size-3.5 shrink-0" />
        <span className="max-w-44 truncate">{drag.label}</span>
        {drag.target ? (
          <span className="bg-primary/15 text-primary rounded-sm px-1.5 py-0.5 text-2xs font-semibold">
            → {renderZoneBadge(drag.target)}
          </span>
        ) : null}
      </div>
    </div>
  );
}
