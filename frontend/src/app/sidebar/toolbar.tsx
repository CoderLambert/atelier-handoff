/**
 * @file 渲染会话抽屉的项目标题、新建会话与搜索工具栏。
 * @implementation 项目标题打开现有项目选择器，视图控制与收起操作在顶部对齐。
 * @updated 2027-01-01T02:14:35+08:00
 */
import type { ReactNode, RefObject } from 'react';
import { ChevronDown, Folder, PanelLeftClose, Search, SquarePen } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { SidebarSearchBar } from './search-bar';
import { AppTooltip } from '@components/ui/tooltip';

export function SidebarToolbar({
  searchOpen,
  search,
  searchInput,
  searchTrigger,
  projectName,
  viewControl,
  onSearchChange,
  onOpenSearch,
  onCloseSearch,
  onNew,
  onProjects,
  onToggleCollapsed,
}: {
  searchOpen: boolean;
  search: string;
  searchInput: RefObject<HTMLInputElement | null>;
  searchTrigger: RefObject<HTMLButtonElement | null>;
  projectName?: string;
  viewControl: ReactNode;
  onSearchChange: (value: string) => void;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onNew: () => void;
  onProjects: () => void;
  onToggleCollapsed?: () => void;
}) {
  const { t } = useUiTranslation('navigation');
  const projectLabel = projectName
    ? t('sidebar.switchProject', { name: projectName })
    : t('sidebar.sectionProjects');
  return (
    <>
      <div className="sidebar-project-bar">
        <AppTooltip content={projectLabel} side="bottom">
          <Button
            variant="ghost"
            size="xs"
            className="sidebar-project-picker"
            aria-label={projectLabel}
            onClick={onProjects}
          >
            <Folder data-icon="inline-start" aria-hidden="true" />
            <span className="truncate">{projectName ?? t('sidebar.sectionProjects')}</span>
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </Button>
        </AppTooltip>
        {viewControl}
        {onToggleCollapsed ? (
          <AppTooltip content={t('sidebar.collapse')} side="bottom">
            <Button
              variant="ghost"
              size="icon-xs"
              className="sidebar-icon"
              onClick={onToggleCollapsed}
              aria-label={t('sidebar.collapse')}
            >
              <PanelLeftClose aria-hidden="true" />
            </Button>
          </AppTooltip>
        ) : null}
      </div>
      <div className="sidebar-toolbar">
        {searchOpen ? (
          <SidebarSearchBar
            inputRef={searchInput}
            value={search}
            onChange={onSearchChange}
            onClose={onCloseSearch}
          />
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="sidebar-new-session"
              onClick={onNew}
              aria-label={t('sidebar.newSession')}
            >
              <SquarePen data-icon="inline-start" aria-hidden="true" />
              <span className="truncate">{t('sidebar.newSession')}</span>
            </Button>
            <AppTooltip content={t('sidebar.search')} side="bottom">
              <Button
                ref={searchTrigger}
                variant="ghost"
                size="icon-sm"
                className="sidebar-icon"
                aria-label={t('sidebar.search')}
                onClick={onOpenSearch}
              >
                <Search aria-hidden="true" />
              </Button>
            </AppTooltip>
          </>
        )}
      </div>
    </>
  );
}
