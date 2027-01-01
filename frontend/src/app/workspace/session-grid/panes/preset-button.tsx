/**
 * @file 从工作台现有标题栏访问布局预设和自由拆分。
 * @implementation 复用工作台菜单和图标按钮，所有操作委托给 SG01 布局动作。
 * @updated 2027-01-01T18:48:00+08:00
 */
import { PanelsTopLeft } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { GridAction, GridLayout, Preset } from '../model/types';

const presets = ['one', 'two', 'three', 'lead', 'four', 'six'] satisfies Preset[];

export function SessionGridPresetButton({
  layout,
  dispatch,
}: {
  layout?: GridLayout;
  dispatch: (action: GridAction) => void;
}) {
  const { t } = useUiTranslation('workbench');
  const split = layout?.root.kind === 'split';
  return (
    <DropdownMenu>
      <AppTooltip content={t('grid.presets')} side="bottom">
        <DropdownMenuTrigger asChild>
          <Button
            size="xs"
            variant={split ? 'secondary' : 'ghost'}
            className="session-grid-toggle"
            aria-label={t('grid.presets')}
            aria-pressed={split}
          >
            <PanelsTopLeft aria-hidden="true" />
            <span>{t('grid.short')}</span>
          </Button>
        </DropdownMenuTrigger>
      </AppTooltip>
      <DropdownMenuContent>
        {presets.map((preset) => (
          <DropdownMenuItem key={preset} onSelect={() => dispatch({ type: 'preset', preset })}>
            {t(`grid.${preset}`)}
          </DropdownMenuItem>
        ))}
        {layout && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => dispatch({ type: 'split', paneId: layout.focus, axis: 'horizontal' })}
            >
              {t('grid.splitRight')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => dispatch({ type: 'split', paneId: layout.focus, axis: 'vertical' })}
            >
              {t('grid.splitDown')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
