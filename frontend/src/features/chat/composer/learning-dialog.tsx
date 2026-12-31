/**
 * @file 管理仅当前项目使用的学习建议和已确认偏好。
 * @implementation 按需读取和刷新，确认前冻结授权与建议范围，采用后按返回版本纠正或忘记以撤销。
 * @updated 2027-01-01T01:46:00+08:00
 */
import { useState, useRef } from 'react';
import type { LearningAction, LearningView } from '@shared/memory/learning';
import { personalDimension } from '@shared/memory/personal';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@components/ui/dialog';
import { ApiError } from '@/api/client';
import { useUiTranslation } from '@/i18n';
import { useMemoryLearning } from '@/use-query/memory/use-memory-learning';
import { useUpdateMemoryLearning } from '@/use-query/memory/use-update-memory-learning';
import { LearningReview, type LearningIntent } from './learning-review';

function LearningList({
  view,
  review,
  busy,
}: {
  view: LearningView;
  review: (intent: LearningIntent) => void;
  busy: boolean;
}) {
  const { t, locale } = useUiTranslation('chat');
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">
          {t(
            view.reauthorize
              ? 'learning.paused'
              : view.enabled
                ? 'learning.enabled'
                : 'learning.disabled',
          )}
        </h3>
        <div className="flex flex-wrap gap-2">
          {(!view.enabled || view.reauthorize) && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !view.route || !view.model}
              onClick={() => review({ action: 'enable' })}
            >
              {t(view.reauthorize ? 'learning.reauthorize' : 'learning.enable')}
            </Button>
          )}
          {view.enabled && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => review({ action: 'disable' })}
            >
              {t('learning.disable')}
            </Button>
          )}
        </div>
      </div>
      <p className="text-muted-foreground">
        {view.model && view.route
          ? t('learning.budget', { model: view.model, remaining: view.remaining })
          : t('learning.noModel')}
      </p>
      <h3 className="font-medium">{t('learning.candidates')}</h3>
      {!view.candidates.length && <p className="text-muted-foreground">{t('learning.none')}</p>}
      {view.candidates.map(({ choice, signal, explicit, sessions, expiresAt }) => (
        <div
          key={choice}
          role="group"
          aria-label={t(`personal.choice.${choice}`)}
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <div className="grid gap-1">
            <p>{t(`personal.choice.${choice}`)}</p>
            <p className="text-xs text-muted-foreground">
              {t(`learning.signal.${signal}`)} ·{' '}
              {explicit ? t('learning.explicit') : t('learning.sessions', { count: sessions })} ·{' '}
              {t('learning.expires', { date: dates.format(expiresAt) })}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => review({ action: 'accept', choice })}
            >
              {t('learning.accept')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => review({ action: 'dismiss', choice })}
            >
              {t('learning.dismiss')}
            </Button>
          </div>
        </div>
      ))}
      <h3 className="font-medium">{t('learning.saved')}</h3>
      {!view.choices.length && <p className="text-muted-foreground">{t('learning.empty')}</p>}
      {view.choices.map((choice) => (
        <div
          key={choice}
          role="group"
          aria-label={t(`personal.choice.${choice}`)}
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <p>{t(`personal.choice.${choice}`)}</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => review({ action: 'correct', choice })}
            >
              {t('learning.correct')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => review({ action: 'forget', choice })}
            >
              {t('learning.forget')}
            </Button>
          </div>
        </div>
      ))}
      {view.choices.length > 0 && (
        <p className="text-xs leading-relaxed text-muted-foreground">{t('learning.promote')}</p>
      )}
    </>
  );
}

type Review = { view: LearningView; intent: LearningIntent };
export default function LearningDialog({
  projectId,
  onClose,
  onRestoreFocus,
}: {
  projectId: string;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const title = useRef<HTMLHeadingElement>(null);
  const query = useMemoryLearning(projectId);
  const update = useUpdateMemoryLearning(projectId);
  const [pending, setPending] = useState<Review>();
  const [undo, setUndo] = useState<Review>();
  const busy = query.isFetching || update.isPending;
  const conflict = update.error instanceof ApiError && update.error.status === 409;
  const close = () => {
    if (update.isPending) return;
    if (pending) setPending(undefined);
    else onClose();
  };
  function save(input: LearningAction) {
    if (!pending || busy) return;
    update.mutate(input, {
      onSuccess(view) {
        if (input.action === 'accept') {
          const previous = pending.view.choices.find(
            (item) => personalDimension(item) === personalDimension(input.choice),
          );
          setUndo({ view, intent: { action: 'undo', choice: input.choice, previous } });
        } else setUndo(undefined);
        setPending(undefined);
      },
      onError() {
        setPending(undefined);
        setUndo(undefined);
      },
    });
  }
  async function refresh() {
    const result = await query.refetch();
    if (result.isSuccess) {
      setUndo(undefined);
      update.reset();
    }
  }
  const view = query.data;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="flex w-full max-w-xl flex-col overflow-hidden"
        showCloseButton={!update.isPending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          title.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle ref={title} tabIndex={-1} className="outline-none">
            {t('learning.title')}
          </DialogTitle>
          <DialogDescription>{t('learning.description')}</DialogDescription>
        </DialogHeader>
        {pending ? (
          <LearningReview {...pending} busy={busy} save={save} cancel={close} />
        ) : (
          <>
            <div className="grid min-h-0 gap-3 overflow-y-auto px-1 text-sm">
              {query.isFetching && <p role="status">{t('learning.loading')}</p>}
              {query.isError ? (
                <p role="alert" className="text-destructive">
                  {t('learning.loadFailed')}
                </p>
              ) : (
                update.isError && (
                  <p role="alert" className="text-destructive">
                    {t(conflict ? 'learning.stale' : 'learning.failed')}
                  </p>
                )
              )}
              {undo && (
                <div className="flex items-center justify-between gap-2">
                  <span role="status">{t('learning.updated')}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setPending(undo)}
                  >
                    {t('learning.undo')}
                  </Button>
                </div>
              )}
              {view && (
                <LearningList
                  view={view}
                  review={(intent) => setPending({ view, intent })}
                  busy={busy || query.isError || update.isError}
                />
              )}
            </div>
            <DialogFooter className="shrink-0">
              <Button variant="outline" disabled={busy} onClick={() => void refresh()}>
                {t('learning.refresh')}
              </Button>
              <Button onClick={close}>{t('personal.close')}</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
