/**
 * @file 渲染会话内的规划输入或临时旁问面板。
 * @implementation 使用独立表单和有界回复区，键盘提交沿用主输入框的 IME 保护。
 * @updated 2026-11-29T16:34:00+08:00
 */
import { useId, useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import type { CommandPane } from './hooks/use-session-commands';
import { Markdown } from './markdown';
import { useComposerKeymap } from './use-composer-keymap';
import { commandError } from './session-command-errors';

export function SessionCommandPane({
  pane,
  planBlocked,
  onChange,
  onSubmit,
  onStop,
  onClear,
  onClose,
}: {
  pane: CommandPane;
  planBlocked: boolean;
  onChange: (text: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const side = pane.name === 'btw';
  const pending = pane.state.status === 'pending';
  const blocked = !side && planBlocked;
  const failed = pane.state.status === 'error';
  const invalid = pane.state.status === 'tooLong';
  const focus = pane.focus;
  useLayoutEffect(() => {
    const element = input.current;
    if (!element || element.closest('[inert]')) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [focus]);
  const keymap = useComposerKeymap({
    consumeCompletion: () => false,
    onSubmit: () => {
      if (!pending && !blocked && pane.text.trim()) onSubmit();
    },
    onEscape: () => {
      if (!pending || side) onClose();
    },
  });

  return (
    <section className="session-command-pane" aria-labelledby={`${id}-title`}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id={`${id}-title`}>{t(side ? 'commands.sideTitle' : 'commands.planTitle')}</h2>
          <FieldDescription id={`${id}-help`}>
            {t(side ? 'commands.sideHelp' : 'commands.planHelp')}
          </FieldDescription>
        </div>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t('commands.close')}
          disabled={pending && !side}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </header>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending && !blocked && pane.text.trim()) onSubmit();
        }}
      >
        <Field data-invalid={invalid || undefined}>
          <FieldLabel htmlFor={`${id}-input`}>
            {t(side ? 'commands.question' : 'commands.goal')}
          </FieldLabel>
          <Textarea
            id={`${id}-input`}
            ref={input}
            className="min-h-16 max-h-28"
            rows={2}
            value={pane.text}
            readOnly={pending}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-help ${id}-keyboard${invalid ? ` ${id}-validation` : ''}`}
            onChange={(event) => onChange(event.target.value)}
            onCompositionStart={keymap.onCompositionStart}
            onCompositionEnd={keymap.onCompositionEnd}
            onKeyDown={keymap.onKeyDown}
          />
          {invalid ? (
            <FieldError id={`${id}-validation`}>
              {t(side ? 'commands.sideTooLong' : 'draft.tooLong')}
            </FieldError>
          ) : null}
        </Field>
        <span id={`${id}-keyboard`} className="sr-only">
          {t('commands.keyboard')}
        </span>
        {blocked && !pending ? (
          <p className="text-sm text-muted-foreground">{t('commands.planBlocked')}</p>
        ) : null}
        {failed && pane.state.status === 'error' ? (
          <FieldError>
            {commandError(
              pane.state.cause,
              t(side ? 'commands.sideFailed' : 'commands.planFailed'),
              t,
            )}
          </FieldError>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground" role="status">
            {pending
              ? t(side ? 'commands.sidePending' : 'commands.planPending')
              : pane.state.status === 'cancelled'
                ? t('commands.sideStopped')
                : ''}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {side && (pane.text || pane.state.status !== 'idle') ? (
              <Button type="button" size="sm" variant="ghost" onClick={onClear}>
                {t('commands.clearSide')}
              </Button>
            ) : null}
            {side && pending ? (
              <Button
                key="stop"
                type="button"
                size="sm"
                variant="outline"
                onClick={(event) => {
                  event.preventDefault();
                  onStop();
                }}
              >
                {t('commands.stopSide')}
              </Button>
            ) : (
              <Button
                key="submit"
                type="submit"
                size="sm"
                disabled={blocked || pending || !pane.text.trim()}
              >
                {t(side ? 'commands.ask' : 'commands.startPlan')}
              </Button>
            )}
          </div>
        </div>
      </form>
      {pane.state.status === 'answered' ? (
        <div
          className="session-command-answer"
          role="region"
          tabIndex={0}
          aria-label={t('commands.answer')}
        >
          <p className="text-xs text-muted-foreground" role="status">
            {t(
              pane.state.value.contextLimited ? 'commands.contextLimited' : 'commands.answerReady',
            )}
          </p>
          {pane.state.value.answer.trim() ? <Markdown text={pane.state.value.answer} /> : null}
        </div>
      ) : null}
    </section>
  );
}
