/**
 * @file 渲染侧栏常驻主导航分区（工作场景 + 工作台能力）与极简底部系统栏。
 * @implementation 消费 navigation-registry 声明式注册表，使用语义化 role="group" 分组，展开态与折叠态底栏保持一致顺序。
 * @updated 2026-12-02T03:42:00-06:00
 */
import { memo } from 'react';
import { FolderOpen, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { SidebarNavItem } from '../navigation-registry';
import type { View } from '../store';

function renderNavButtons(
  items: readonly SidebarNavItem[],
  view: View,
  collapsed: boolean,
  onView: (view: View) => void,
  t: (key: SidebarNavItem['labelKey']) => string,
) {
  return items.map(({ id, labelKey, Icon }) => {
    const active = view === id;
    return collapsed ? (
      <Button
        key={id}
        variant="ghost"
        size="icon-sm"
        className="sidebar-icon"
        aria-label={t(labelKey)}
        aria-current={active ? 'page' : undefined}
        title={t(labelKey)}
        onClick={() => onView(id)}
      >
        <Icon aria-hidden="true" />
      </Button>
    ) : (
      <Button
        key={id}
        type="button"
        variant="ghost"
        size="sm"
        className="sidebar-nav-item"
        aria-current={active ? 'page' : undefined}
        onClick={() => onView(id)}
      >
        <Icon aria-hidden="true" />
        <span className="truncate">{t(labelKey)}</span>
      </Button>
    );
  });
}

export const SidebarNavSection = memo(function SidebarNavSection({
  workspaceItems,
  manageItems,
  view,
  collapsed,
  onView,
}: {
  workspaceItems: readonly SidebarNavItem[];
  manageItems: readonly SidebarNavItem[];
  view: View;
  collapsed: boolean;
  onView: (view: View) => void;
}) {
  const { t } = useUiTranslation('navigation');
  return (
    <div className="sidebar-nav-section">
      {workspaceItems.length > 0 ? (
        <div
          role="group"
          className="sidebar-nav-group"
          aria-label={t('sidebar.workspaceNavigation')}
        >
          {renderNavButtons(workspaceItems, view, collapsed, onView, t)}
        </div>
      ) : null}
      {manageItems.length > 0 ? (
        <div
          role="group"
          className="sidebar-nav-group sidebar-nav-group-manage"
          aria-label={t('sidebar.manageNavigation')}
        >
          {renderNavButtons(manageItems, view, collapsed, onView, t)}
        </div>
      ) : null}
    </div>
  );
});

export const SidebarFooter = memo(function SidebarFooter({
  view,
  collapsed,
  onProjects,
  onSettings,
}: {
  view: View;
  collapsed: boolean;
  onProjects: () => void;
  onSettings: () => void;
}) {
  const { t } = useUiTranslation('navigation');
  return (
    <div role="group" className="sidebar-bottom" aria-label={t('sidebar.mainNavigation')}>
      {collapsed ? (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            className="sidebar-icon sidebar-settings"
            onClick={onSettings}
            aria-label={t('sidebar.settings')}
            aria-current={view === 'settings' ? 'page' : undefined}
            title={t('sidebar.settings')}
          >
            <Settings aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="sidebar-icon"
            onClick={onProjects}
            aria-label={t('sidebar.workspaceSettings')}
            title={t('sidebar.workspaceSettings')}
          >
            <FolderOpen aria-hidden="true" />
          </Button>
        </>
      ) : (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="sidebar-footer-item sidebar-settings"
            onClick={onSettings}
            aria-label={t('sidebar.settings')}
            aria-current={view === 'settings' ? 'page' : undefined}
          >
            <Settings aria-hidden="true" />
            <span className="truncate">{t('sidebar.settings')}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="sidebar-icon"
            onClick={onProjects}
            aria-label={t('sidebar.workspaceSettings')}
            title={t('sidebar.workspaceSettings')}
          >
            <FolderOpen aria-hidden="true" />
          </Button>
        </>
      )}
    </div>
  );
});
