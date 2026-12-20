/**
 * @file 以零首屏开销的方式懒加载 PluginSlotHost 槽位渲染器，并按需触发声明了 onSlot:<slotId> 的受信插件激活。
 * @implementation 仅订阅指定 slotId 的贡献点数量与加载器状态版本（status-bar 同时感知 bottom-drawer 贡献点）；无贡献点且无匹配懒激活插件时不触发任何懒加载 chunk，守住 workspace 与 index 打包预算。
 * @updated 2026-12-20T01:36:00-08:00
 */
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import type { PluginSlotId } from '@shared/plugins';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { trustedPluginLoader } from '../host-sdk/trusted-loader';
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
  const loaderStateVersion = useSyncExternalStore(
    trustedPluginLoader.subscribeState,
    trustedPluginLoader.getStateVersion,
    trustedPluginLoader.getStateVersion,
  );
  const count = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () =>
      trustedPluginRegistry.getSlotItems(slotId).length +
      (slotId === 'status-bar' ? trustedPluginRegistry.getSlotItems('bottom-drawer').length : 0),
    () =>
      trustedPluginRegistry.getSlotItems(slotId).length +
      (slotId === 'status-bar' ? trustedPluginRegistry.getSlotItems('bottom-drawer').length : 0),
  );

  useEffect(() => {
    if (trustedPluginLoader.hasDeferredForEvent(`onSlot:${slotId}`)) {
      void trustedPluginLoader.activateByEvent(`onSlot:${slotId}`);
    }
    if (
      slotId === 'status-bar' &&
      trustedPluginLoader.hasDeferredForEvent('onSlot:bottom-drawer')
    ) {
      void trustedPluginLoader.activateByEvent('onSlot:bottom-drawer');
    }
  }, [loaderStateVersion, slotId]);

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
