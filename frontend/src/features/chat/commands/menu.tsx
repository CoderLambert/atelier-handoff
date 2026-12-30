/**
 * @file 显示会话规划与上下文压缩命令的状态、提示和临时输入退出入口。
 * @implementation 根据服务端模式与当前命令（`/plan` / `/compact`）显示对应徽章、提示与错误恢复文案；仅在临时命令输入时提供退出操作。
 * @updated 2026-12-05T01:40:00+08:00
 */
import { X } from 'lucide-react';
import type { SessionCommandName } from '@shared/sessions/session-commands';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { useSessionCommands } from '../hooks/use-session-commands';
import { commandError } from './errors';
import { AppTooltip } from '@components/ui/tooltip';

export type SessionCommandsHandle = ReturnType<typeof useSessionCommands>;

export function SessionCommandOverlay({
  commands,
  command,
  pickedPlan,
  transient,
  statusId,
  onExit,
  blockedInput,
  blockedRun,
}: {
  commands?: SessionCommandsHandle;
  command?: { name: SessionCommandName; argument: string } | null;
  pickedPlan: boolean;
  transient: boolean;
  statusId: string;
  onExit: () => void;
  blockedInput: boolean;
  blockedRun: boolean;
}) {
  const { t } = useUiTranslation('chat');
  if (!commands) return null;
  const { planMode, planPending, compactPending, commandError: error, target } = commands;
  const commandArgument = command?.argument;
  const isCompact = command?.name === 'compact';
  if (
    commandArgument === undefined &&
    !pickedPlan &&
    !planPending &&
    !planMode?.pending &&
    target === 'off' &&
    !error
  )
    return null;
  const errorText =
    error?.status === 'tooLong'
      ? t(error.command === 'compact' ? 'commands.compactTooLong' : 'draft.tooLong')
      : error?.status === 'error'
        ? commandError(
            error.cause,
            t(error.command === 'compact' ? 'commands.compactFailed' : 'commands.planFailed'),
            t,
          )
        : '';
  const hint =
    errorText ||
    (compactPending
      ? t('commands.compactPending')
      : planPending
        ? t('commands.planPending')
        : command
          ? t(
              commands.canSubmit(command.argument, command.name)
                ? isCompact
                  ? 'commands.compactUsage'
                  : 'commands.planUsage'
                : 'commands.planBlocked',
            )
          : pickedPlan
            ? t('commands.planUsage')
            : blockedInput
              ? t('commands.planTextOnly')
              : blockedRun && target === 'on'
                ? t('commands.planWaitRun')
                : target === 'on'
                  ? t('commands.planReadOnlyHelp')
                  : '');
  return (
    <div className="composer-command-bar">
      <div
        id={statusId}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1"
        role={errorText ? 'alert' : 'status'}
      >
        {planMode?.pending ? (
          <Badge variant="info">
            {t(planMode.pending === 'on' ? 'commands.modePendingOn' : 'commands.modePendingOff')}
          </Badge>
        ) : planMode?.mode === 'on' ? (
          <Badge variant="info">{t('commands.modeActive')}</Badge>
        ) : null}
        {hint ? (
          <span className={cn('text-xs', errorText ? 'text-destructive' : 'text-muted-foreground')}>
            {hint}
          </span>
        ) : null}
      </div>
      {transient && (commandArgument !== undefined || pickedPlan) ? (
        <AppTooltip content={t('commands.close')} side="top">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('commands.close')}

            disabled={planPending}
            onClick={onExit}
          >
            <X aria-hidden="true" />
          </Button>
        </AppTooltip>
      ) : null}
    </div>
  );
}
