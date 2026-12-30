/**
 * @file 渲染侧栏会话区顶栏标题、级联视图控制菜单与快速添加项目按钮。
 * @implementation 使用 DropdownMenuSub 实现分组方式、会话排序、项目排序（动态）、筛选、展示、快捷开关与全部标为已读操作，严格使用设计系统语义令牌。
 * @updated 2026-12-02T06:12:00-06:00
 */
import {
  Archive,
  ArrowDownAZ,
  ArrowUpDown,
  Check,
  CheckCheck,
  Filter,
  FolderPlus,
  Layers,
  ListFilter,
  Pin,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import {
  clearSidebarFilters,
  hasActiveSidebarFilters,
  setSidebarArchivedOnly,
  setSidebarAutoPinActive,
  setSidebarGroupBy,
  setSidebarProjectSort,
  setSidebarSessionSort,
  setSidebarShowAllSessions,
  setSidebarShowProjectSubtitle,
  setSidebarShowRelativeTime,
  setSidebarVisibleSessionLimit,
  toggleSidebarFilter,
  VISIBLE_SESSION_PRESETS,
  type SidebarGroupBy,
  type SidebarPreferences,
  type SidebarProjectSort,
  type SidebarSessionSort,
} from '@features/sidebar';
import { AppTooltip } from '@components/ui/tooltip';

function OptionCheck({ checked }: { checked: boolean }) {
  return (
    <span className="sidebar-view-menu-check" aria-hidden="true">
      {checked ? <Check /> : null}
    </span>
  );
}

export function SidebarListHeader({
  prefs,
  hasUnseenOutcomes,
  onMarkAllRead,
  onAddProject,
}: {
  prefs: SidebarPreferences;
  hasUnseenOutcomes: boolean;
  onMarkAllRead: () => void;
  onAddProject: () => void;
}) {
  const { t } = useUiTranslation('navigation');
  const activeFilterCount =
    Number(prefs.filters.running) + Number(prefs.filters.unread) + Number(prefs.filters.scheduled);
  const filtersActive = hasActiveSidebarFilters(prefs);
  const heading =
    prefs.groupBy === 'project' ? t('sidebar.sectionProjects') : t('sidebar.sectionConversations');

  const groupOptions: readonly { value: SidebarGroupBy; label: string }[] = [
    { value: 'project', label: t('sidebar.view.groupProject') },
    { value: 'status', label: t('sidebar.view.groupStatus') },
    { value: 'none', label: t('sidebar.view.groupNone') },
  ];

  const sessionSortOptions: readonly { value: SidebarSessionSort; label: string }[] = [
    { value: 'created', label: t('sidebar.view.sortCreated') },
    { value: 'updated', label: t('sidebar.view.sortUpdated') },
    { value: 'title', label: t('sidebar.view.sortTitle') },
    { value: 'manual', label: t('sidebar.view.sortManual') },
  ];

  const projectSortOptions: readonly { value: SidebarProjectSort; label: string }[] = [
    { value: 'custom', label: t('sidebar.view.projectCustom') },
    { value: 'recent', label: t('sidebar.view.projectRecent') },
    { value: 'name', label: t('sidebar.view.projectName') },
  ];

  return (
    <div className="sidebar-list-header">
      <span className="sidebar-list-header-title">{heading}</span>
      <div className="sidebar-list-header-actions">
        <DropdownMenu>
          <AppTooltip content={t('sidebar.viewControl')} side="bottom">
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="sidebar-list-header-btn"
                data-active={filtersActive || undefined}
                aria-label={t('sidebar.viewControl')}
              >
                <Filter aria-hidden="true" />
                {filtersActive ? <span className="sidebar-filter-dot" aria-hidden="true" /> : null}
              </Button>
            </DropdownMenuTrigger>
          </AppTooltip>
          <DropdownMenuContent className="sidebar-view-menu" align="end" sideOffset={6}>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Layers aria-hidden="true" />
                <span>{t('sidebar.view.groupBy')}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="sidebar-view-submenu">
                {groupOptions.map((opt) => (
                  <DropdownMenuItem key={opt.value} onSelect={() => setSidebarGroupBy(opt.value)}>
                    <OptionCheck checked={prefs.groupBy === opt.value} />
                    <span>{opt.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ArrowUpDown aria-hidden="true" />
                <span>{t('sidebar.view.sortConversations')}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="sidebar-view-submenu">
                {sessionSortOptions.map((opt) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onSelect={() => setSidebarSessionSort(opt.value)}
                  >
                    <OptionCheck checked={prefs.sessionSort === opt.value} />
                    <span>{opt.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            {prefs.groupBy === 'project' ? (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <ArrowDownAZ aria-hidden="true" />
                  <span>{t('sidebar.view.sortProjects')}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="sidebar-view-submenu">
                  {projectSortOptions.map((opt) => (
                    <DropdownMenuItem
                      key={opt.value}
                      onSelect={() => setSidebarProjectSort(opt.value)}
                    >
                      <OptionCheck checked={prefs.projectSort === opt.value} />
                      <span>{opt.label}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : null}

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ListFilter aria-hidden="true" />
                <span>{t('sidebar.view.filter')}</span>
                {activeFilterCount > 0 ? (
                  <span className="sidebar-view-menu-badge">{activeFilterCount}</span>
                ) : null}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="sidebar-view-submenu">
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    toggleSidebarFilter('running');
                  }}
                >
                  <OptionCheck checked={prefs.filters.running} />
                  <span>{t('sidebar.view.filterRunning')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    toggleSidebarFilter('unread');
                  }}
                >
                  <OptionCheck checked={prefs.filters.unread} />
                  <span>{t('sidebar.view.filterUnread')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    toggleSidebarFilter('scheduled');
                  }}
                >
                  <OptionCheck checked={prefs.filters.scheduled} />
                  <span>{t('sidebar.view.filterScheduled')}</span>
                </DropdownMenuItem>
                {filtersActive ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => clearSidebarFilters()}>
                      <RotateCcw aria-hidden="true" />
                      <span>{t('sidebar.view.clearFilters')}</span>
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SlidersHorizontal aria-hidden="true" />
                <span>{t('sidebar.view.display')}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="sidebar-view-submenu">
                <DropdownMenuLabel>{t('sidebar.view.visibleCountLabel')}</DropdownMenuLabel>
                {VISIBLE_SESSION_PRESETS.map((count) => (
                  <DropdownMenuItem
                    key={count}
                    onSelect={() => setSidebarVisibleSessionLimit(count)}
                  >
                    <OptionCheck
                      checked={!prefs.showAllSessions && prefs.defaultVisibleSessions === count}
                    />
                    <span>{count}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => setSidebarShowAllSessions(true)}>
                  <OptionCheck checked={prefs.showAllSessions} />
                  <span>{t('sidebar.view.visibleCountAll')}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    setSidebarShowRelativeTime(!prefs.showRelativeTime);
                  }}
                >
                  <OptionCheck checked={prefs.showRelativeTime} />
                  <span>{t('sidebar.view.showRelativeTime')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    setSidebarShowProjectSubtitle(!prefs.showProjectSubtitle);
                  }}
                >
                  <OptionCheck checked={prefs.showProjectSubtitle} />
                  <span>{t('sidebar.view.showProjectSubtitle')}</span>
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSeparator />

            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setSidebarAutoPinActive(!prefs.autoPinActive);
              }}
            >
              <Pin aria-hidden="true" />
              <span className="flex-1">{t('sidebar.view.autoPin')}</span>
              <OptionCheck checked={prefs.autoPinActive} />
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setSidebarArchivedOnly(!prefs.archivedOnly);
              }}
            >
              <Archive aria-hidden="true" />
              <span className="flex-1">{t('sidebar.view.archivedOnly')}</span>
              <OptionCheck checked={prefs.archivedOnly} />
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            <DropdownMenuItem disabled={!hasUnseenOutcomes} onSelect={onMarkAllRead}>
              <CheckCheck aria-hidden="true" />
              <span>{t('sidebar.view.markAllRead')}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <AppTooltip content={t('sidebar.addProject')} side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="sidebar-list-header-btn"
            aria-label={t('sidebar.addProject')}

            onClick={onAddProject}
          >
            <FolderPlus aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
    </div>
  );
}
