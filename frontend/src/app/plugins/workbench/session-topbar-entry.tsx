/**
 * @file 渲染会话页右上角顶栏的 session-topbar 插件槽位与全屏代码工作台快切胶囊入口。
 * @implementation 采用紧凑零换行胶囊展示「</> 代码工作台 · N [Alt+\]」，实时汇总 ide-main 已打开标签与槽位贡献数（tabular-nums），并并排托管外部插件注册的 session-topbar 贡献项。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useSyncExternalStore } from 'react';
import { Code2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useOpenWorkbenchAction } from './workbench-host-frame';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { LazyPluginSlotHost } from '../slots/lazy-plugin-slot-host';
import { pluginSurfaceRegistry } from '../surfaces/surface-store';
import { AppTooltip } from '@components/ui/tooltip';

export interface SessionTopbarEntryProps {
  readonly projectId: string | null;
  readonly onOpenWorkbench?: () => void;
}

export function SessionTopbarEntry({ projectId, onOpenWorkbench }: SessionTopbarEntryProps) {
  const contextOpen = useOpenWorkbenchAction();
  const handleOpen = onOpenWorkbench ?? contextOpen ?? undefined;
  const { t } = useUiTranslation('plugins');
  const mainSurfaceSnapshot = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    () => pluginSurfaceRegistry.getHostGroupSnapshot('ide-main'),
    () => pluginSurfaceRegistry.getHostGroupSnapshot('ide-main'),
  );
  const mainSlotItems = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems('ide-main'),
    () => trustedPluginRegistry.getSlotItems('ide-main'),
  );
  const openCount = mainSurfaceSnapshot.tabs.length + mainSlotItems.length;

  return (
    <div className="wb-topbar-entry" data-workbench-topbar-entry="true">
      <LazyPluginSlotHost
        slotId="session-topbar"
        projectId={projectId}
        className="wb-topbar-slot-items"
      />
      <AppTooltip content={t('workbench.openButtonAria')}>
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="wb-topbar-capsule"
          aria-label={t('workbench.openButtonAria')}
          onClick={handleOpen}
        >
          <Code2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="wb-topbar-capsule-label">{t('workbench.openButton')}</span>
          {openCount > 0 ? (
            <span className="wb-topbar-capsule-count" aria-hidden="true">
              · {openCount}
            </span>
          ) : null}
          <kbd className="wb-kbd-hint" aria-hidden="true">
            {t('workbench.shortcutToggle')}
          </kbd>
        </Button>
      </AppTooltip>
    </div>
  );
}
