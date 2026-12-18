/**
 * @file 以零首屏开销的方式懒加载 PluginSlotHost 槽位渲染器。
 * @implementation 仅订阅指定 slotId 的贡献点数量（status-bar 同时感知 bottom-drawer 贡献点以展示底部抽屉开关）；无贡献点时直接返回 null，不触发任何懒加载 chunk，严格守住 workspace 与 index 打包预算。
 * @updated 2026-12-18T15:00:00+08:00
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import type { PluginSlotId } from '@shared/plugins';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import type { PluginDockPosition } from './plugin-layout-store';

const AsyncPluginSlotHost = lazy(() =>
  import('./plugin-slot-host').then((mod) => ({ default: mod.PluginSlotHost })),
);

export interface LazyPluginSlotHostProps {
  readonly slotId: PluginSlotId;
  readonly projectId?: string | null;
  readonly dockPosition?: PluginDockPosition;
  readonly className?: string;
}

export function LazyPluginSlotHost({
  slotId,
  projectId,
  dockPosition,
  className,
}: LazyPluginSlotHostProps) {
  const count = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () =>
      trustedPluginRegistry.getSlotItems(slotId).length +
      (slotId === 'status-bar' ? trustedPluginRegistry.getSlotItems('bottom-drawer').length : 0),
    () =>
      trustedPluginRegistry.getSlotItems(slotId).length +
      (slotId === 'status-bar' ? trustedPluginRegistry.getSlotItems('bottom-drawer').length : 0),
  );

  if (count === 0) return null;

  return (
    <Suspense fallback={null}>
      <AsyncPluginSlotHost
        slotId={slotId}
        projectId={projectId}
        dockPosition={dockPosition}
        className={className}
      />
    </Suspense>
  );
}
