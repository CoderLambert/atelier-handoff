/**
 * @file EditorTabBar 的更多操作（Overflow）下拉菜单组件。
 * @implementation 从 EditorTabBar 拆离溢出菜单渲染与关闭逻辑，支持重开已关闭标签、全部保存、关闭其他与关闭已保存标签。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { RefObject } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { HostTooltip } from '../host-ui-registry';
import { usePluginI18n } from '../i18n';

export interface TabOverflowMenuProps {
  readonly tabCount: number;
  readonly activePath: string | null;
  readonly recentlyClosedCount: number;
  readonly dirtyCount: number;
  readonly hasOtherCleanTabs: boolean;
  readonly hasAnyCleanTabs: boolean;
  readonly menuOpen: boolean;
  readonly menuWrapRef: RefObject<HTMLDivElement | null>;
  readonly menuBtnRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleOpen: () => void;
  readonly onCloseMenu: () => void;
  readonly onReopenLastClosedTab?: () => void;
  readonly onSaveAllDirtyTabs?: () => void;
  readonly onCloseOtherTabs?: (keepPath: string) => void;
  readonly onCloseCleanTabs?: () => void;
}

export function TabOverflowMenu({
  tabCount,
  activePath,
  recentlyClosedCount,
  dirtyCount,
  hasOtherCleanTabs,
  hasAnyCleanTabs,
  menuOpen,
  menuWrapRef,
  menuBtnRef,
  onToggleOpen,
  onCloseMenu,
  onReopenLastClosedTab,
  onSaveAllDirtyTabs,
  onCloseOtherTabs,
  onCloseCleanTabs,
}: TabOverflowMenuProps) {
  const { t } = usePluginI18n();

  const closeAndFocus = () => {
    onCloseMenu();
    menuBtnRef.current?.focus();
  };

  return (
    <div ref={menuWrapRef} className="ce-tabs-overflow">
      <HostTooltip content={`Tab actions (${tabCount} open)`}>
        <button
          ref={menuBtnRef}
          type="button"
          className="ce-icon-btn"
          aria-label="Tab actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={onToggleOpen}
        >
          <MoreHorizontal size={13} aria-hidden="true" />
        </button>
      </HostTooltip>
      {menuOpen && (
        <div className="ce-popover-menu" role="menu" aria-label="Tab actions">
          <div className="ce-popover-header">{`${tabCount} open tabs`}</div>
          {onReopenLastClosedTab && (
            <button
              type="button"
              role="menuitem"
              className="ce-popover-item"
              disabled={recentlyClosedCount === 0}
              onClick={() => {
                onReopenLastClosedTab();
                closeAndFocus();
              }}
            >
              {t('tabs.reopenClosed')}
            </button>
          )}
          {onSaveAllDirtyTabs && (
            <button
              type="button"
              role="menuitem"
              className="ce-popover-item"
              disabled={dirtyCount === 0}
              onClick={() => {
                onSaveAllDirtyTabs();
                closeAndFocus();
              }}
            >
              {t('tabs.saveAll')}
            </button>
          )}
          {onCloseOtherTabs && activePath && (
            <button
              type="button"
              role="menuitem"
              className="ce-popover-item"
              disabled={!hasOtherCleanTabs}
              onClick={() => {
                onCloseOtherTabs(activePath);
                closeAndFocus();
              }}
            >
              {t('tabs.closeOthers')}
            </button>
          )}
          {onCloseCleanTabs && (
            <button
              type="button"
              role="menuitem"
              className="ce-popover-item"
              disabled={!hasAnyCleanTabs}
              onClick={() => {
                onCloseCleanTabs();
                closeAndFocus();
              }}
            >
              {t('tabs.closeSaved')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
