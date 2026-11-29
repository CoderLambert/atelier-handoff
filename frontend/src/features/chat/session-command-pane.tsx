/**
 * @file 渲染紧凑的临时旁问回复浮卡。
 * @implementation 仅在提交旁问后展示问题摘要、运行状态与有界回答区，不再额外堆叠第二输入框。
 * @updated 2026-11-29T18:30:00+08:00
 */
import { useId } from 'react';
import { LoaderCircle, MessageCircleQuestion, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { useUiTranslation } from '@/i18n';
import type { SideCard } from './hooks/use-session-commands';
import { Markdown } from './markdown';
import { commandError } from './session-command-errors';

export function SessionCommandPane({
  card,
  onStop,
  onClose,
}: {
  card: SideCard;
  onStop: () => void;
  onClose: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const pending = card.state.status === 'pending';

  return (
    <section className="session-command-pane" aria-labelledby={`${id}-title`}>
      <header className="session-command-header">
        <div className="session-command-header-main">
          <span id={`${id}-title`} className="composer-command-pill" data-command="btw">
            <MessageCircleQuestion aria-hidden="true" />
            <span>{t('commands.sideTitle')}</span>
          </span>
          <p className="session-command-question" title={card.question}>
            {card.question}
          </p>
        </div>
        <div className="session-command-actions">
          {pending ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={(event) => {
                event.preventDefault();
                onStop();
              }}
            >
              <Square data-icon="inline-start" aria-hidden="true" />
              {t('commands.stopSide')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('commands.clearSide')}
            title={t('commands.clearSide')}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </header>
      {pending ? (
        <p className="session-command-status" role="status">
          <LoaderCircle className="animate-spin" aria-hidden="true" />
          <span>{t('commands.sidePending')}</span>
        </p>
      ) : card.state.status === 'cancelled' ? (
        <p className="session-command-status" role="status">
          {t('commands.sideStopped')}
        </p>
      ) : card.state.status === 'error' ? (
        <FieldError>{commandError(card.state.cause, t('commands.sideFailed'), t)}</FieldError>
      ) : card.state.status === 'answered' ? (
        <div
          className="session-command-answer"
          role="region"
          tabIndex={0}
          aria-label={t('commands.answer')}
        >
          {card.state.value.contextLimited ? (
            <p className="text-xs text-muted-foreground mb-1" role="status">
              {t('commands.contextLimited')}
            </p>
          ) : (
            <span className="sr-only" role="status">
              {t('commands.answerReady')}
            </span>
          )}
          {card.state.value.answer.trim() ? <Markdown text={card.state.value.answer} /> : null}
        </div>
      ) : null}
    </section>
  );
}
