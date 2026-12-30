/**
 * @file 渲染会话抽屉底栏（添加项目入口）。
 * @implementation 全局主导航与设置入口已统一收口至 ActivityRail，抽屉底栏仅保留与项目会话树直接相关的「添加项目」操作。
 * @updated 2026-12-14T21:47:00-08:00
 */
import { memo } from 'react';
import { FolderPlus } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export const SidebarFooter = memo(function SidebarFooter({
  onProjects,
}: {
  onProjects: () => void;
}) {
  const { t } = useUiTranslation('navigation');
  return (
    <div className="sidebar-bottom">
      <AppTooltip content={t('sidebar.workspaceSettings')} side="top">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="sidebar-footer-item"
          onClick={onProjects}
          aria-label={t('sidebar.addProject')}
        >
          <FolderPlus aria-hidden="true" />
          <span className="truncate">{t('sidebar.addProject')}</span>
        </Button>
      </AppTooltip>
    </div>
  );
});
