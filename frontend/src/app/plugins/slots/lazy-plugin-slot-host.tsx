/**
 * @file 以零首屏开销的方式懒加载 PluginSlotHost 槽位渲染器。
 * @implementation 仅订阅指定 slotId 的贡献点数量；当无贡献点时直接返回 null，不触发任何懒加载 chunk，严格守住 workspace 与 index 打包预算。
 * @updated 2026-12-17T21:48:00+08:00
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import type { PluginSlotId } from '@shared/plugins';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';

const AsyncPluginSlotHost = lazy(() =>
  import('./plugin-slot-host').then((mod) => ({ default: mod.PluginSlotHost })),
);

export interface LazyPluginSlotHostProps {
  readonly slotId: PluginSlotId;
  readonly projectId?: string | null;
  readonly className?: string;
}

export function LazyPluginSlotHost({ slotId, projectId, className }: LazyPluginSlotHostProps) {
  const count = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems(slotId).length,
    () => trustedPluginRegistry.getSlotItems(slotId).length,
  );

  if (count === 0) return null;

  return (
    <Suspense fallback={null}>
      <AsyncPluginSlotHost slotId={slotId} projectId={projectId} className={className} />
    </Suspense>
  );
}
