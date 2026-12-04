/**
 * @file 显示会话规划命令的状态、提示和临时输入退出入口。
 * @implementation 根据服务端模式显示徽章，分别提示命令请求、草稿限制和错误；仅在临时命令输入时提供退出操作。
 * @updated 2026-11-30T11:01:20+08:00
 */
import { X } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { useSessionCommands } from '../hooks/use-session-commands';
import { commandError } from './errors';

export type SessionCommandsHandle = ReturnType<typeof useSessionCommands>;

export function SessionCommandOverlay({
  commands,
  commandArgument,
  pickedPlan,
  transient,
  statusId,
  onExit,
  blockedInput,
  blockedRun,
}: {
  commands?: SessionCommandsHandle;
  commandArgument?: string;
  pickedPlan: boolean;
  transient: boolean;
  statusId: string;
  onExit: () => void;
  blockedInput: boolean;
  blockedRun: boolean;
}) {
  const { t } = useUiTranslation('chat');
  if (!commands) return null;
  const { planMode, planPending, commandError: error, target } = commands;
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
      ? t('draft.tooLong')
      : error?.status === 'error'
        ? commandError(error.cause, t('commands.planFailed'), t)
        : '';
  const hint =
    errorText ||
    (planPending
      ? t('commands.planPending')
      : commandArgument !== undefined
        ? t(commands.canSubmit(commandArgument) ? 'commands.planUsage' : 'commands.planBlocked')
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
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t('commands.close')}
          title={t('commands.close')}
          disabled={planPending}
          onClick={onExit}
        >
          <X aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
