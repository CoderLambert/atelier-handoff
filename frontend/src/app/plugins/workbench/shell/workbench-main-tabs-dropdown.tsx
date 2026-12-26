/**
 * @file WorkbenchMainArea 已打开 Surface 标签下拉菜单组件。
 * @implementation 渲染标签计数按钮、快速切换菜单与关闭其他/全部标签操作。
 * @updated 2026-12-26T07:02:00-08:00
 */
import { ChevronDown } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import {
  pluginSurfaceRegistry,
  type DisambiguatedSurfaceTab,
} from '@/app/plugins/surfaces/surface-store';

export interface WorkbenchMainTabsDropdownProps {
  readonly tabs: readonly DisambiguatedSurfaceTab[];
  readonly activeTabKey: string | null;
}

export function WorkbenchMainTabsDropdown({ tabs, activeTabKey }: WorkbenchMainTabsDropdownProps) {
  const { t } = useUiTranslation('plugins');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="wb-tabs-count-btn"
          aria-label={t('workbench.openTabsMenu', { count: tabs.length })}
        >
          <span>{tabs.length}</span>
          <ChevronDown className="size-3" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          {tabs.map(({ tab, displayLabel, parentHint }) => (
            <DropdownMenuItem
              key={tab.key}
              onSelect={() => pluginSurfaceRegistry.focusTab(tab.key)}
            >
              <span className="truncate">{displayLabel}</span>
              {parentHint ? <span className="wb-main-tab-parent ml-2">{parentHint}</span> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {activeTabKey ? (
            <DropdownMenuItem
              onSelect={() => pluginSurfaceRegistry.closeOtherTabs(activeTabKey, 'ide-main')}
            >
              {t('workbench.closeOtherTabs')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => pluginSurfaceRegistry.closeAllTabs('ide-main')}>
            {t('workbench.closeAllTabs')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
