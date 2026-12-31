/**
 * @file 聚合工作区主栏的插件扩展舞台与底部宿主（多标签 Surface、可停靠抽屉槽位、三区拖拽停靠预览层、状态栏槽位与共享 Toast 浮层）。
 * @implementation 保持插件舞台和各停靠位置的生命周期独立于会话菜单；主会话状态贡献移入顶栏，其他视图沿用原槽位。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { SessionControlSlot } from '@components/session-controls/session-control-slot';
import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { hostToastStore } from '@components/ui/toast-store';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { LazyPluginSlotHost } from './lazy-plugin-slot-host';
import {
  pluginLayoutStore,
  SIDE_DOCK_MIN_VIEWPORT_WIDTH,
  type PluginDockPosition,
} from './plugin-layout-store';
import { LazyPluginSurfaceHost } from '../surfaces/lazy-plugin-surface-host';

const HostToastViewport = lazy(() =>
  import('@components/ui/toast').then((mod) => ({ default: mod.HostToastViewport })),
);

const AsyncPluginDockDropOverlay = lazy(() =>
  import('./plugin-dock-overlay').then((mod) => ({ default: mod.PluginDockDropOverlay })),
);

function LazyHostToastViewport() {
  const { t } = useUiTranslation('plugins');
  const hasVisibleContent = useSyncExternalStore(
    hostToastStore.subscribe,
    hostToastStore.hasVisibleContent,
    () => false,
  );
  if (!hasVisibleContent) return null;
  return (
    <Suspense fallback={null}>
      <HostToastViewport
        closeLabel={t('toast.close')}
        viewDetailsLabel={t('toast.viewDetails')}
        detailsTitle={t('toast.detailsTitle')}
      />
    </Suspense>
  );
}

function LazyPluginDockDropOverlay() {
  const isDragging = useSyncExternalStore(
    pluginLayoutStore.subscribe,
    () => pluginLayoutStore.getSnapshot().dragState !== null,
    () => false,
  );
  if (!isDragging) return null;
  return (
    <Suspense fallback={null}>
      <AsyncPluginDockDropOverlay />
    </Suspense>
  );
}

function useCompactViewport(): boolean {
  const [compact, setCompact] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < SIDE_DOCK_MIN_VIEWPORT_WIDTH : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(`(max-width: ${SIDE_DOCK_MIN_VIEWPORT_WIDTH - 1}px)`);
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  return compact;
}

export interface WorkspacePluginChromeProps {
  readonly projectId: string | null;
  readonly children?: ReactNode;
}

export function WorkspacePluginChrome({ projectId, children }: WorkspacePluginChromeProps) {
  const dockPosition = useSyncExternalStore(
    pluginLayoutStore.subscribe,
    () => pluginLayoutStore.getSnapshot().dockPosition,
    () => 'bottom' as PluginDockPosition,
  );
  const isCompactViewport = useCompactViewport();
  const effectiveDock: PluginDockPosition = isCompactViewport ? 'bottom' : dockPosition;
  const isSide = effectiveDock === 'left' || effectiveDock === 'right';
  const dockOrderClass = effectiveDock === 'left' ? 'order-1' : 'order-2';
  const contentOrderClass = effectiveDock === 'left' ? 'order-2' : 'order-1';

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div
        data-plugin-dock-stage={effectiveDock}
        className={cn(
          'relative flex min-h-0 min-w-0 flex-1 overflow-hidden',
          isSide ? 'flex-row' : 'flex-col',
        )}
      >
        <div
          className={cn('flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden', contentOrderClass)}
        >
          {children}
        </div>
        <LazyPluginSurfaceHost
          projectId={projectId}
          dockPosition={effectiveDock}
          className={dockOrderClass}
        />
        <LazyPluginSlotHost
          slotId="bottom-drawer"
          projectId={projectId}
          dockPosition={effectiveDock}
          className={dockOrderClass}
        />
        <LazyPluginDockDropOverlay />
      </div>
      <SessionControlSlot name="plugins">
        <LazyPluginSlotHost slotId="status-bar" projectId={projectId} className="shrink-0" />
      </SessionControlSlot>
      <LazyHostToastViewport />
    </div>
  );
}
