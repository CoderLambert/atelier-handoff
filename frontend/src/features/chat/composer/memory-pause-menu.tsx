/**
 * @file 在输入工具栏选择自动记忆的停用范围。
 * @implementation 复用宿主单选菜单，区分单轮草稿和创建时固定的会话策略，说明已发送内容无法撤回。
 * @updated 2027-01-01T01:07:00+08:00
 */
import { BookX, BrainCog } from 'lucide-react';
import type { Draft } from '@shared/types';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

export function MemoryPauseMenu({
  value,
  disabled,
  sessionDisabled,
  newSession,
  onChange,
}: {
  value?: Draft['memoryPause'];
  disabled: boolean;
  sessionDisabled?: boolean;
  newSession: boolean;
  onChange: (value: Draft['memoryPause']) => void;
}) {
  const { t } = useUiTranslation('chat');
  const scope =
    sessionDisabled || (newSession && value === 'session') ? 'session' : value ? 'turn' : 'default';
  const label = t(
    scope === 'session'
      ? 'composer.memorySessionOff'
      : scope === 'turn'
        ? 'composer.memoryTurnOff'
        : 'composer.memoryMenu',
  );
  return (
    <DropdownMenu>
      <AppTooltip content={label}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
          >
            {scope === 'default' ? <BrainCog aria-hidden="true" /> : <BookX aria-hidden="true" />}
          </Button>
        </DropdownMenuTrigger>
      </AppTooltip>
      <DropdownMenuContent side="top" align="start" className="max-w-72">
        <DropdownMenuLabel>
          {sessionDisabled ? t('composer.memorySessionOff') : t('composer.memoryMenu')}
        </DropdownMenuLabel>
        {!sessionDisabled && (
          <>
            <DropdownMenuRadioGroup
              value={scope}
              onValueChange={(choice) => {
                if (disabled) return;
                if (choice === 'default') onChange(undefined);
                if (choice === 'turn' || (newSession && choice === 'session')) onChange(choice);
              }}
            >
              <DropdownMenuRadioItem value="default">
                {t('composer.memoryDefault')}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="turn">{t('composer.memoryTurn')}</DropdownMenuRadioItem>
              {newSession && (
                <DropdownMenuRadioItem value="session">
                  {t('composer.memorySession')}
                </DropdownMenuRadioItem>
              )}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <p className="px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
          {t('composer.memoryBoundary')}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
