/**
 * @file 渲染侧栏顶部工具栏（展开态品牌/搜索/收起 与 折叠态最近会话菜单/快捷按钮）。
 * @implementation 隔离顶部展开态与折叠态分支，保持 sidebar.tsx 精简聚焦于会话树与状态编排。
 * @updated 2026-12-02T02:44:00-06:00
 */
import type { RefObject } from 'react';
import {
  FolderOpen,
  MessagesSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from 'lucide-react';
import type { Run, RunStatus } from '@shared/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import type { SessionSwitchItem } from './session-switcher-model';
import { CollapsedSessionMenuItems } from './sidebar-collapsed-sessions';
import { SidebarSearchBar } from './sidebar-search-bar';
import type { View } from './store';

export function SidebarToolbar({
  collapsed,
  view,
  searchOpen,
  search,
  searchInput,
  searchTrigger,
  recentSessions,
  selected,
  bySession,
  unseenOutcomes,
  runStatus,
  onSearchChange,
  onOpenSearch,
  onCloseSearch,
  onView,
  onProjects,
  onSession,
  onNew,
  onOpenSwitcher,
  onToggleCollapsed,
}: {
  collapsed: boolean;
  view: View;
  searchOpen: boolean;
  search: string;
  searchInput: RefObject<HTMLInputElement | null>;
  searchTrigger: RefObject<HTMLButtonElement | null>;
  recentSessions: readonly SessionSwitchItem[];
  selected?: string;
  bySession: ReadonlyMap<string, Pick<Run, 'status'>>;
  unseenOutcomes: Readonly<Record<string, RunStatus | undefined>>;
  runStatus: Partial<Record<RunStatus | 'idle', string>>;
  onSearchChange: (value: string) => void;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onView: (view: View) => void;
  onProjects: () => void;
  onSession: (id: string) => void;
  onNew: () => void;
  onOpenSwitcher?: () => void;
  onToggleCollapsed?: () => void;
}) {
  const { t } = useUiTranslation('navigation');
  return (
    <div className="sidebar-toolbar">
      {searchOpen && !collapsed ? (
        <SidebarSearchBar
          inputRef={searchInput}
          value={search}
          onChange={onSearchChange}
          onClose={onCloseSearch}
        />
      ) : collapsed ? (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="sidebar-home sidebar-icon"
                aria-label={t('sidebar.sessionsAndProjects')}
                aria-current={view === 'chat' ? 'page' : undefined}
                title={t('sidebar.sessionsAndProjects')}
              >
                <MessagesSquare aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="sidebar-session-menu sidebar-session-menu-wide"
              side="right"
              align="start"
              sideOffset={10}
              collisionPadding={12}
            >
              <DropdownMenuGroup>
                <DropdownMenuItem
                  className="sidebar-session-menu-item"
                  onSelect={() => onView('chat')}
                >
                  <MessagesSquare aria-hidden="true" />
                  {t('links.chat')}
                </DropdownMenuItem>
                <DropdownMenuItem className="sidebar-session-menu-item" onSelect={onProjects}>
                  <FolderOpen aria-hidden="true" />
                  {t('sidebar.workspaceSettings')}
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <CollapsedSessionMenuItems
                recentSessions={recentSessions}
                selected={selected}
                bySession={bySession}
                unseenOutcomes={unseenOutcomes}
                runStatus={runStatus}
                onSession={onSession}
                onOpenSwitcher={onOpenSwitcher}
              />
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="sidebar-toolbar-actions">
            <Button
              ref={searchTrigger}
              variant="ghost"
              size="icon-sm"
              className="sidebar-icon"
              aria-label={t('sidebar.search')}
              title={t('sidebar.search')}
              disabled={!onOpenSwitcher && !onToggleCollapsed}
              onClick={() => {
                if (onOpenSwitcher) {
                  onOpenSwitcher();
                  return;
                }
                onToggleCollapsed?.();
                onOpenSearch();
              }}
            >
              <Search aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="sidebar-icon"
              onClick={onNew}
              aria-label={t('sidebar.newSession')}
              title={t('sidebar.newSession')}
            >
              <Plus aria-hidden="true" />
            </Button>
            {onToggleCollapsed ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="sidebar-icon"
                onClick={onToggleCollapsed}
                aria-label={t('sidebar.expand')}
                title={t('sidebar.expand')}
              >
                <PanelLeftOpen aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <span className="sidebar-brand">{t('brand.name')}</span>
          <div className="sidebar-toolbar-actions">
            <Button
              ref={searchTrigger}
              variant="ghost"
              size="icon-sm"
              className="sidebar-icon"
              aria-label={t('sidebar.search')}
              title={t('sidebar.search')}
              onClick={onOpenSearch}
            >
              <Search aria-hidden="true" />
            </Button>
            {onToggleCollapsed ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="sidebar-icon"
                onClick={onToggleCollapsed}
                aria-label={t('sidebar.collapse')}
                title={t('sidebar.collapse')}
              >
                <PanelLeftClose aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
