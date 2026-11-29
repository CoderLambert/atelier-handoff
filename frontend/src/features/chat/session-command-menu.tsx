/**
 * @file 提供会话规划命令按钮和输入区内联状态条。
 * @implementation 展示规划命令的激活、阻塞、进行中及错误状态，并提供退出操作。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { ClipboardList, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { useSessionCommands } from './hooks/use-session-commands';
import { commandError } from './session-command-errors';

export type SessionCommandsHandle = Pick<
  ReturnType<typeof useSessionCommands>,
  | 'activeCommand'
  | 'commandError'
  | 'planBlocked'
  | 'planPending'
  | 'activate'
  | 'deactivate'
  | 'clearError'
  | 'submit'
>;

export function SessionCommandButtons({
  activeCommand,
  planPending,
  activate,
}: Pick<SessionCommandsHandle, 'activeCommand' | 'planPending' | 'activate'>) {
  const { t } = useUiTranslation('chat');
  return (
    <>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className={cn(
          'composer-action-btn composer-command-btn',
          activeCommand === 'plan' && 'is-active',
        )}
        aria-label={t('commands.menuPlan')}
        aria-pressed={activeCommand === 'plan'}
        title={`${t('commands.menuPlan')} — ${t('commands.planShortHelp')}`}
        disabled={planPending}
        onClick={() => activate('plan')}
      >
        <ClipboardList aria-hidden="true" />
      </Button>
    </>
  );
}

function SessionCommandBar({
  activeCommand,
  planBlocked,
  planPending,
  error,
  statusId,
  onClose,
}: {
  activeCommand: 'plan';
  planBlocked: boolean;
  planPending: boolean;
  error?: SessionCommandsHandle['commandError'];
  statusId: string;
  onClose: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const blocked = planBlocked && !planPending;
  const errorText =
    error?.status === 'tooLong'
      ? t('draft.tooLong')
      : error?.status === 'error'
        ? commandError(error.cause, t('commands.planFailed'), t)
        : '';

  return (
    <div className="composer-command-bar" data-command={activeCommand}>
      <span className="composer-command-pill">
        <ClipboardList aria-hidden="true" />
        <span>{t('commands.planShort')}</span>
      </span>
      <span id={statusId} className="composer-command-hint" role={errorText ? 'alert' : 'status'}>
        {errorText ? (
          <span className="text-destructive">{errorText}</span>
        ) : planPending ? (
          t('commands.planPending')
        ) : blocked ? (
          t('commands.planBlocked')
        ) : (
          t('commands.planShortHelp')
        )}
      </span>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className="composer-command-close"
        aria-label={t('commands.close')}
        title={t('commands.close')}
        disabled={planPending}
        onClick={onClose}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

export function SessionCommandOverlay({ commands, visibleCommand, statusId, onExit }: {
  commands?: SessionCommandsHandle;
  visibleCommand: 'plan' | null;
  statusId: string;
  onExit: () => void;
}) {
  if (!commands || !visibleCommand) return null;
  return <SessionCommandBar
    activeCommand={visibleCommand}
    planBlocked={commands.planBlocked}
    planPending={commands.planPending}
    error={commands.commandError}
    statusId={statusId}
    onClose={onExit}
  />;
}
