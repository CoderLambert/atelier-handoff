/**
 * @file 懒加载多标签插件 Surface 容器与宿主 Toast 浮层，无打开标签页/通知时零加载开销。
 * @implementation 仅在存在打开的 Surface 标签页时经 React.lazy 加载 PluginSurfaceTabs，守住 workspace chunk 体积预算。
 * @updated 2026-12-20T19:30:00-08:00
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import type { PluginDockPosition } from '../slots/plugin-layout-store';
import { pluginSurfaceRegistry } from './surface-store';

const PluginSurfaceTabs = lazy(() =>
  import('./plugin-surface-tabs').then((mod) => ({ default: mod.PluginSurfaceTabs })),
);

export interface LazyPluginSurfaceHostProps {
  readonly projectId?: string | null;
  readonly dockPosition?: PluginDockPosition;
  readonly className?: string;
}

export function LazyPluginSurfaceHost({
  projectId,
  dockPosition,
  className,
}: LazyPluginSurfaceHostProps) {
  const hasTabs = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    () => pluginSurfaceRegistry.getDockSnapshot().tabs.length > 0,
    () => false,
  );

  if (!hasTabs) return null;

  return (
    <Suspense fallback={null}>
      <PluginSurfaceTabs projectId={projectId} dockPosition={dockPosition} className={className} />
    </Suspense>
  );
}
