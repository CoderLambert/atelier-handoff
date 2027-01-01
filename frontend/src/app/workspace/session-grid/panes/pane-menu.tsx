/**
 * @file 提供分栏、标签移动、合并和交换的键盘可达菜单。
 * @implementation 从当前栏及其活动标签生成 SG01 动作，最大化与撤销由视图处理。
 * @updated 2027-01-01T16:44:51+08:00
 */
import { Ellipsis } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { GridAction, Pane } from '../model/types';

interface PaneMenuProps {
  pane: Pane;
  panes: readonly Pane[];
  maximized: boolean;
  canMaximize: boolean;
  dispatch: (action: GridAction) => void;
  onSelectSession?: () => void;
  onToggleMaximize: () => void;
  onClose: (id: string) => void;
}

export function PaneMenu({
  pane,
  panes,
  maximized,
  canMaximize,
  dispatch,
  onSelectSession,
  onToggleMaximize,
  onClose,
}: PaneMenuProps) {
  const { t } = useUiTranslation('workbench');
  const active = pane.active;
  const activeIndex = active ? pane.tabs.indexOf(active) : -1;
  const other = panes
    .map((target, index) => ({ target, index }))
    .filter(({ target }) => target.id !== pane.id);
  const options = [
    {
      label: t('grid.merge'),
      action: (target: Pane): GridAction => ({ type: 'merge', paneId: pane.id, into: target.id }),
    },
    {
      label: t('grid.swap'),
      action: (target: Pane): GridAction => ({ type: 'swap', paneId: pane.id, otherId: target.id }),
    },
  ] as const;

  return (
    <DropdownMenu>
      <AppTooltip content={t('grid.paneActions')} side="bottom">
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label={t('grid.paneActions')}>
            <Ellipsis aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </AppTooltip>
      <DropdownMenuContent>
        {onSelectSession && (
          <DropdownMenuItem onSelect={onSelectSession}>{t('grid.select')}</DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={() => dispatch({ type: 'split', paneId: pane.id, axis: 'horizontal' })}
        >
          {t('grid.splitRight')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => dispatch({ type: 'split', paneId: pane.id, axis: 'vertical' })}
        >
          {t('grid.splitDown')}
        </DropdownMenuItem>
        {canMaximize && (
          <DropdownMenuItem onSelect={onToggleMaximize}>
            {t(maximized ? 'grid.restore' : 'grid.maximize')}
          </DropdownMenuItem>
        )}
        {other.length > 0 &&
          options.map(({ action, label }) => (
            <DropdownMenuSub key={label}>
              <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto">
                {other.map(({ target, index }) => (
                  <DropdownMenuItem key={target.id} onSelect={() => dispatch(action(target))}>
                    {t('grid.pane', { count: index + 1 })}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ))}
        {active && (
          <>
            <DropdownMenuSeparator />
            {other.length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t('grid.move')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto">
                  {other.map(({ target, index }) => (
                    <DropdownMenuItem
                      key={target.id}
                      onSelect={() =>
                        dispatch({ type: 'move', paneId: target.id, sessionId: active })
                      }
                    >
                      {t('grid.pane', { count: index + 1 })}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuItem
              disabled={activeIndex <= 0}
              onSelect={() =>
                dispatch({
                  type: 'move',
                  paneId: pane.id,
                  sessionId: active,
                  index: activeIndex - 1,
                })
              }
            >
              {t('grid.moveLeft')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={activeIndex >= pane.tabs.length - 1}
              onSelect={() =>
                dispatch({
                  type: 'move',
                  paneId: pane.id,
                  sessionId: active,
                  index: activeIndex + 1,
                })
              }
            >
              {t('grid.moveRight')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onClose(active)}>{t('grid.close')}</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
