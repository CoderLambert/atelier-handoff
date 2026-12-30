/**
 * @file 渲染会话抽屉顶部工具栏（新建会话、树内搜索与收起抽屉）。
 * @implementation 聚焦会话抽屉专属操作，移除原双轨折叠态与重复品牌标题，保持 sidebar.tsx 精简聚焦于会话树与状态编排。
 * @updated 2026-12-14T21:47:00-08:00
 */
import type { RefObject } from 'react';
import { PanelLeftClose, Plus, Search } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { SidebarSearchBar } from './search-bar';
import { AppTooltip } from '@components/ui/tooltip';

export function SidebarToolbar({
  searchOpen,
  search,
  searchInput,
  searchTrigger,
  onSearchChange,
  onOpenSearch,
  onCloseSearch,
  onNew,
  onToggleCollapsed,
}: {
  searchOpen: boolean;
  search: string;
  searchInput: RefObject<HTMLInputElement | null>;
  searchTrigger: RefObject<HTMLButtonElement | null>;
  onSearchChange: (value: string) => void;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onNew: () => void;
  onToggleCollapsed?: () => void;
}) {
  const { t } = useUiTranslation('navigation');
  return (
    <div className="sidebar-toolbar" data-search-open={searchOpen ? 'true' : undefined}>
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
            variant="ghost"
            size="sm"
            className="sidebar-new-session"
            onClick={onNew}
            aria-label={t('sidebar.newSession')}
          >
            <Plus aria-hidden="true" />
            <span className="truncate">{t('sidebar.newSession')}</span>
          </Button>
          <div className="sidebar-toolbar-actions">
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
            {onToggleCollapsed ? (
              <AppTooltip content={t('sidebar.collapse')} side="bottom">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="sidebar-icon"
                  onClick={onToggleCollapsed}
                  aria-label={t('sidebar.collapse')}
                >
                  <PanelLeftClose aria-hidden="true" />
                </Button>
              </AppTooltip>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
