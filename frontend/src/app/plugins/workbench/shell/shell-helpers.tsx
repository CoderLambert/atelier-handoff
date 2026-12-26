/**
 * @file WorkbenchShell 子区域共享的 DOM ID 编码、roving tabindex 计算、槽位面板渲染与指针拖拽辅助。
 * @implementation 抽离跨区域复用的纯函数与通用槽位面板渲染器，消除顶栏/侧栏/主区/底栏之间的重复模板代码。
 * @updated 2026-12-26T06:58:00-08:00
 */
import type { ComponentType, MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import type { PluginSlotRenderProps } from '@shared/plugins';
import type { RegisteredPluginSlotItem } from '@/app/plugins/host-sdk/slot-registry';
import { PluginErrorBoundary } from '@/app/plugins/slots/plugin-error-boundary';
import { buildSlotItemKey } from '../workbench-navigation-store';

export const resolveSlotLabel = (item: RegisteredPluginSlotItem): string =>
  item.label ?? item.title ?? item.id;

export function readSlotBadge(item: RegisteredPluginSlotItem): string | null {
  if (!item.badge) return null;
  try {
    const v = item.badge();
    return v === null || v === undefined || v === '' ? null : String(v);
  } catch {
    return null;
  }
}

export function moveRovingIndex(
  current: number,
  length: number,
  key: string,
  orientation: 'horizontal' | 'vertical',
): number | null {
  if (length <= 0) return null;
  const prevKey = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
  const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';
  if (key === nextKey) return (current + 1) % length;
  if (key === prevKey) return (current - 1 + length) % length;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return null;
}

export const encodeWorkbenchDomIdSegment = (raw: string): string => encodeURIComponent(raw);

export const bindButtonMapRef =
  (map: Map<string, HTMLButtonElement>, key: string) => (el: HTMLButtonElement | null) =>
    el ? void map.set(key, el) : void map.delete(key);

export function startWindowPointerResize(
  activeCleanupRef: MutableRefObject<(() => void) | null>,
  event: ReactPointerEvent<HTMLDivElement>,
  onMove: (moveEvent: PointerEvent) => void,
): void {
  event.preventDefault();
  activeCleanupRef.current?.();
  const cleanup = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', cleanup);
    window.removeEventListener('pointercancel', cleanup);
    if (activeCleanupRef.current === cleanup) {
      activeCleanupRef.current = null;
    }
  };
  activeCleanupRef.current = cleanup;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', cleanup);
  window.addEventListener('pointercancel', cleanup);
}

export function renderWorkbenchSlotItems(params: {
  items: readonly RegisteredPluginSlotItem[];
  slotId: 'ide-sidebar' | 'ide-main' | 'ide-bottom-panel';
  activeKey: string | null;
  panelPrefix: string;
  projectId: string | null;
  onDisablePlugin: (pluginId: string) => void;
}) {
  const { items, slotId, activeKey, panelPrefix, projectId, onDisablePlugin } = params;
  return items.map((item) => {
    const key = buildSlotItemKey(item.pluginId, item.id);
    const isActive = key === activeKey;
    if (!isActive && !item.keepAlive) return null;
    const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
    const mountKey = item.projectScoped ? `${key}:${projectId ?? 'global'}` : key;
    const encodedKey = encodeWorkbenchDomIdSegment(key);
    return (
      <div
        key={mountKey}
        role="tabpanel"
        id={`${panelPrefix}-panel-${encodedKey}`}
        aria-labelledby={`${panelPrefix}-tab-${encodedKey}`}
        hidden={!isActive}
        data-plugin-id={item.pluginId}
        data-plugin-slot-item={item.id}
        data-keep-alive={item.keepAlive ? 'true' : undefined}
        className="wb-slot-pane"
      >
        <PluginErrorBoundary
          pluginId={item.pluginId}
          compact={false}
          onDisablePlugin={onDisablePlugin}
        >
          <Contribution
            pluginId={item.pluginId}
            slotId={slotId}
            contributionId={item.id}
            projectId={projectId}
          />
        </PluginErrorBoundary>
      </div>
    );
  });
}
