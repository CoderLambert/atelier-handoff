/**
 * @file 渲染指定 UI 槽位（composer-toolbar / status-bar 等）中已注册的全部 Tier 2 插件贡献点。
 * @implementation 订阅 TrustedPluginContributionRegistry 快照，为每个贡献点挂载 data-plugin-id 样式作用域容器与 PluginErrorBoundary，并在停用故障插件时调用偏好变更接口。
 * @updated 2026-12-17T23:00:00+08:00
 */
import { type ComponentType, useCallback, useSyncExternalStore } from 'react';
import type { PluginSlotId, PluginSlotRenderProps } from '@shared/plugins';
import { cn } from '@components/ui/utils';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { PluginErrorBoundary } from './plugin-error-boundary';

export interface PluginSlotHostProps {
  readonly slotId: PluginSlotId;
  readonly projectId?: string | null;
  readonly className?: string;
}

export function PluginSlotHost({ slotId, projectId, className }: PluginSlotHostProps) {
  const items = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems(slotId),
    () => trustedPluginRegistry.getSlotItems(slotId),
  );
  const registryProjectId = useSyncExternalStore(
    trustedPluginRegistry.subscribeActiveProject,
    trustedPluginRegistry.getActiveProjectId,
    trustedPluginRegistry.getActiveProjectId,
  );
  const updatePreference = useUpdatePluginPreference();
  const resolvedProjectId = projectId !== undefined ? projectId : registryProjectId;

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

  if (items.length === 0) return null;
  const compact = slotId === 'composer-toolbar' || slotId === 'status-bar';
  const blockLayout = slotId === 'sidebar-section' || slotId === 'bottom-drawer';

  const containerClass =
    slotId === 'status-bar'
      ? 'border-border/70 bg-muted/30 flex flex-wrap items-center gap-2 border-t px-3 py-1 text-xs'
      : slotId === 'sidebar-section'
        ? 'border-border/60 flex max-h-64 shrink-0 flex-col gap-2 overflow-y-auto border-t px-2 py-2 text-xs'
        : slotId === 'bottom-drawer'
          ? 'border-border/70 bg-background/95 max-h-64 shrink-0 overflow-auto border-t px-3 py-2 text-xs flex flex-col gap-2'
          : 'flex flex-wrap items-center gap-1.5';

  return (
    <div data-plugin-slot={slotId} className={cn(containerClass, className)}>
      {items.map((item) => {
        const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
        return (
          <div
            key={`${item.pluginId}:${item.id}`}
            data-plugin-id={item.pluginId}
            data-plugin-slot-item={item.id}
            className={blockLayout ? 'flex min-w-0 flex-col gap-1' : 'inline-flex items-center'}
          >
            {blockLayout && item.title ? (
              <div className="px-1 text-[11px] font-medium text-muted-foreground">{item.title}</div>
            ) : null}
            <PluginErrorBoundary
              pluginId={item.pluginId}
              compact={compact}
              onDisablePlugin={handleDisablePlugin}
            >
              <Contribution
                pluginId={item.pluginId}
                slotId={slotId}
                contributionId={item.id}
                projectId={resolvedProjectId}
              />
            </PluginErrorBoundary>
          </div>
        );
      })}
    </div>
  );
}
