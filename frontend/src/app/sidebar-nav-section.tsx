/**
 * @file 渲染侧栏常驻主导航分区与极简底部系统栏。
 * @implementation 消费 navigation-registry 声明式注册表，分别渲染展开态「图标 + 文本」列表与折叠态图标轨，为后续独立场景页面提供统一挂载点。
 * @updated 2026-12-02T02:42:00-06:00
 */
import { memo } from 'react';
import { FolderOpen, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { SidebarNavItem } from './navigation-registry';
import type { View } from './store';

export const SidebarNavSection = memo(function SidebarNavSection({
  items,
  view,
  collapsed,
  onView,
}: {
  items: readonly SidebarNavItem[];
  view: View;
  collapsed: boolean;
  onView: (view: View) => void;
}) {
  const { t } = useUiTranslation('navigation');
  return (
    <div className="sidebar-nav-section" aria-label={t('sidebar.mainNavigation')}>
      {items.map(({ id, labelKey, Icon }) => {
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
      })}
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
    <div className="sidebar-bottom">
      {collapsed ? (
        <>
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
