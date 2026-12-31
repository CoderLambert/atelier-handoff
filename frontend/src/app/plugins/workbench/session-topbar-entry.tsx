/**
 * @file 渲染会话页右上角顶栏的 session-topbar 插件槽位与全屏代码工作台快切胶囊入口。
 * @implementation 保留代码工作台快捷入口与标签数，将 session-topbar 扩展贡献托管到会话更多操作区。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { SessionControlSlot } from '@components/session-controls/session-control-slot';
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
      <SessionControlSlot name="plugins">
        <LazyPluginSlotHost
          slotId="session-topbar"
          projectId={projectId}
          className="wb-topbar-slot-items"
        />
      </SessionControlSlot>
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
