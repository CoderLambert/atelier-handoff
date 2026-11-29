/**
 * @file 提供桌面会话命令的输入区入口。
 * @implementation 通过现有菜单控件打开独立命令输入，不替换普通草稿。
 * @updated 2026-11-29T16:30:00+08:00
 */
import { Slash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import type { useSessionCommands } from './hooks/use-session-commands';

export type SessionCommandMenuProps = Pick<
  ReturnType<typeof useSessionCommands>,
  'open' | 'sideUnavailable' | 'planPending'
>;

export function SessionCommandMenu({
  open,
  sideUnavailable,
  planPending,
}: SessionCommandMenuProps) {
  const { t } = useUiTranslation('chat');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t('commands.menu')}
          title={t('commands.menu')}
          disabled={planPending}
        >
          <Slash aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        onCloseAutoFocus={(event) => {
          if (event.defaultPrevented || document.activeElement instanceof HTMLTextAreaElement)
            event.preventDefault();
        }}
      >
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => open({ name: 'plan', argument: '' })}>
            {t('commands.menuPlan')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={sideUnavailable}
            onSelect={() => open({ name: 'btw', argument: '' })}
          >
            {t('commands.menuSide')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
