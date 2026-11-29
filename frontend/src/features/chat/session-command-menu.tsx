/**
 * @file 提供会话命令的紧凑工具栏按钮、内联模式条与斜杠补全浮层。
 * @implementation 用单输入框内联模式和斜杠补全替代独立双输入框与简陋下拉菜单。
 * @updated 2026-11-29T18:30:00+08:00
 */
import {
  useEffect,
  useImperativeHandle,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from 'react';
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

export interface SlashCommandPopoverHandle {
  handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean;
}

const COMMAND_ITEMS: Array<{
  name: 'plan';
  slash: string;
  labelKey: 'commands.planShort';
  descKey: 'commands.planShortHelp';
  icon: typeof ClipboardList;
}> = [
  {
    name: 'plan',
    slash: '/plan',
    labelKey: 'commands.planShort',
    descKey: 'commands.planShortHelp',
    icon: ClipboardList,
  },
];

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

export function SlashCommandPopover({
  query,
  planPending,
  onSelect,
  onDismiss,
  keyHandlerRef,
}: {
  query: string | null;
  planPending: boolean;
  onSelect: (name: 'plan') => void;
  onDismiss: () => void;
  keyHandlerRef: Ref<SlashCommandPopoverHandle>;
}) {
  const { t } = useUiTranslation('chat');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const visibleItems =
    query === null
      ? []
      : COMMAND_ITEMS.filter(
          (item) =>
            item.name.startsWith(query) ||
            item.slash.slice(1).startsWith(query) ||
            t(item.labelKey).toLowerCase().includes(query),
        );

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const activeIndex = visibleItems.length ? Math.min(selectedIndex, visibleItems.length - 1) : 0;

  useImperativeHandle(
    keyHandlerRef,
    () => ({
      handleKeyDown(event) {
        if (!visibleItems.length) return false;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setSelectedIndex((prev) => (prev + 1) % visibleItems.length);
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setSelectedIndex((prev) => (prev - 1 + visibleItems.length) % visibleItems.length);
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          onDismiss();
          return true;
        }
        if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
          const item = visibleItems[activeIndex];
          if (!item) return false;
          const disabled = planPending;
          if (disabled) return true;
          event.preventDefault();
          onSelect(item.name);
          return true;
        }
        return false;
      },
    }),
    [activeIndex, onDismiss, onSelect, planPending, visibleItems],
  );

  if (!visibleItems.length) return null;

  return (
    <div className="slash-command-popover" role="listbox" aria-label={t('commands.menu')}>
      {visibleItems.map((item, index) => {
        const Icon = item.icon;
        const disabled = planPending;
        const active = index === activeIndex;
        return (
          <button
            key={item.name}
            type="button"
            role="option"
            aria-selected={active}
            disabled={disabled}
            className={cn('slash-command-item', active && 'is-selected')}
            onMouseEnter={() => setSelectedIndex(index)}
            onMouseDown={(event) => {
              event.preventDefault();
              if (!disabled) onSelect(item.name);
            }}
          >
            <span className="slash-command-icon" aria-hidden="true">
              <Icon />
            </span>
            <span className="slash-command-body">
              <span className="slash-command-title-row">
                <span className="slash-command-title">{t(item.labelKey)}</span>
                <code className="slash-command-tag">{item.slash}</code>
              </span>
              <span className="slash-command-desc">{t(item.descKey)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function SessionCommandOverlay({
  commands,
  slashQuery,
  visibleCommand,
  statusId,
  keyHandlerRef,
  onSelect,
  onExit,
}: {
  commands?: SessionCommandsHandle;
  slashQuery: string | null;
  visibleCommand: 'plan' | null;
  statusId: string;
  keyHandlerRef: Ref<SlashCommandPopoverHandle>;
  onSelect: (name: 'plan') => void;
  onExit: () => void;
}) {
  if (!commands) return null;
  return (
    <>
      {slashQuery !== null ? (
        <SlashCommandPopover
          query={slashQuery}
          planPending={commands.planPending}
          keyHandlerRef={keyHandlerRef}
          onSelect={onSelect}
          onDismiss={onExit}
        />
      ) : null}
      {visibleCommand ? (
        <SessionCommandBar
          activeCommand={visibleCommand}
          planBlocked={commands.planBlocked}
          planPending={commands.planPending}
          error={commands.commandError}
          statusId={statusId}
          onClose={onExit}
        />
      ) : null}
    </>
  );
}
