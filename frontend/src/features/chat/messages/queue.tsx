/**
 * @file 展示当前会话输入区上方的待处理消息队列。
 * @implementation 显示每条队列快照的原生权限、强度和模式，禁止跨模式实时插话。
 * @updated 2027-01-01T20:10:22+08:00
 */
import { accessLabel, effortLabel } from '../interop/codex-labels';
import { useUiTranslation } from '@/i18n';
import { useId, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Run, SessionMessageQueue } from '@shared/types';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { findInsertableRunId } from '../composer/policy';
import { useSessionMessageQueue } from '../hooks/use-session-message-queue';
import { AppTooltip } from '@components/ui/tooltip';

export function MessageQueue({
  sessionId,
  queue,
  archived,
  available,
  activeRun,
  allowInsertion = true,
}: {
  sessionId: string;
  queue: SessionMessageQueue;
  archived: boolean;
  available: boolean;
  activeRun?: Run;
  allowInsertion?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const { t: ti } = useUiTranslation('interop');
  const actions = useSessionMessageQueue(sessionId);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const [reviewId, setReviewId] = useState<string>();
  const head = queue.items.find((item) => !item.delivery);
  const needsReview = head?.scopeChanged === true;
  const resumeDisabled = archived || !available || actions.busy || (needsReview && !!activeRun);
  const priorityDescriptionId = useId();
  const insertRunId = findInsertableRunId(activeRun, sessionId);
  if (!queue.items.length && !actions.error) return null;
  return (
    <section
      className="chat-message-queue"
      data-paused={queue.paused}
      aria-label={t('queue.label')}
    >
      <div className="chat-message-queue-header">
        <span role="status">
          {t('queue.summary', {
            count: queue.items.length,
            status: t(queue.paused ? 'queue.paused' : 'queue.ordered'),
          })}
        </span>
        {queue.paused && queue.items.length > 0 && !head?.extensionStale ? (
          <Button
            ref={resumeButton}
            size="xs"
            variant="outline"
            disabled={resumeDisabled}
            onClick={() => {
              if (needsReview) setReviewId(head.id);
              else actions.onResume();
            }}
          >
            {t(actions.resuming ? 'queue.resuming' : needsReview ? 'queue.review' : 'queue.resume')}
          </Button>
        ) : null}
      </div>
      <p id={priorityDescriptionId} className="sr-only">
        {t('queue.priorityHelp')}
      </p>
      {queue.items.length > 0 ? (
        <ol className="chat-message-queue-items">
          {queue.items.map((item, index) => {
            const deliveryPending = item.delivery === 'waiting' || item.delivery === 'sending';
            const deliveryLabel =
              item.delivery === 'waiting'
                ? t('queue.waiting')
                : item.delivery === 'sending'
                  ? t('queue.sending')
                  : item.delivery === 'unknown'
                    ? t('queue.unknown')
                    : undefined;
            return (
              <li key={item.id} className="chat-message-queue-item">
                <span className="chat-message-queue-position" aria-hidden="true">
                  {index + 1}
                </span>
                <div className="chat-message-queue-copy">
                  <details>
                    <AppTooltip content={item.text} side="top">
                      <summary
                        aria-label={t('queue.viewMessage', { number: index + 1, text: item.text })}
                      >
                        <ChevronRight
                          data-icon="inline-start"
                          className="chat-message-queue-chevron"
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.text}</span>
                      </summary>
                    </AppTooltip>
                    <p className="chat-message-queue-text">{item.text}</p>
                    {(item.codexAccess || item.codexEffort || item.codexMode) && (
                      <p className="text-xs text-muted-foreground">
                        {ti(item.codexMode === 'plan' ? 'planEnabled' : 'defaultEnabled')} ·{' '}
                        {ti(accessLabel(item.codexAccess))} · {ti(effortLabel(item.codexEffort))}
                      </p>
                    )}
                  </details>
                  {item.error ? (
                    <p className="chat-message-queue-error">
                      {item.extensionStale
                        ? t('queue.extensionStale')
                        : item.scopeChanged
                          ? t('queue.scopeChanged')
                          : item.error}
                    </p>
                  ) : null}
                </div>
                <div className="chat-message-queue-actions">
                  {deliveryLabel ? (
                    <span
                      className="chat-message-queue-delivery"
                      data-delivery={item.delivery}
                      role="status"
                    >
                      {deliveryLabel}
                    </span>
                  ) : null}
                  {allowInsertion &&
                  item.insertion &&
                  !item.extensionStale &&
                  (item.insertion !== 'live' || item.codexMode === activeRun?.config.codexMode) ? (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={
                        archived || !available || actions.busy || !insertRunId || !!item.delivery
                      }
                      aria-label={t(
                        item.insertion === 'live'
                          ? 'queue.insertMessage'
                          : 'queue.prioritizeMessage',
                        { number: index + 1 },
                      )}
                      aria-describedby={
                        item.insertion === 'priority' ? priorityDescriptionId : undefined
                      }
                      onClick={() => {
                        if (!insertRunId || item.delivery || !item.insertion) return;
                        actions.onInsert({
                          itemId: item.id,
                          runId: insertRunId,
                          mode: item.insertion,
                        });
                      }}
                    >
                      {actions.insertingId === item.id
                        ? item.insertion === 'live'
                          ? t('queue.inserting')
                          : t('queue.prioritizing')
                        : item.insertion === 'live'
                          ? t('queue.insert')
                          : t('queue.prioritize')}
                    </Button>
                  ) : null}
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={archived || actions.busy || deliveryPending}
                    aria-label={t('queue.withdrawMessage', { number: index + 1 })}
                    onClick={() => actions.onWithdraw(item.id)}
                  >
                    {actions.withdrawingId === item.id
                      ? t('queue.withdrawing')
                      : t('queue.withdraw')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {actions.error ? (
        <p className="chat-message-queue-error" role="alert">
          {actions.error}
        </p>
      ) : null}
      {reviewId && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setReviewId(undefined);
          }}
        >
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              resumeButton.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('queue.reviewTitle')}</DialogTitle>
              <DialogDescription>{t('queue.reviewDescription')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReviewId(undefined)}>
                {t('queue.reviewCancel')}
              </Button>
              <Button
                disabled={resumeDisabled || !needsReview || head.id !== reviewId}
                onClick={() => {
                  actions.onResume(reviewId);
                  setReviewId(undefined);
                }}
              >
                {t('queue.reviewConfirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
