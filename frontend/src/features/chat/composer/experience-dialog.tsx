/**
 * @file 管理本项目的任务复盘开关、来源核对与经验采用。
 * @implementation 按需加载 Skill 提炼与原任务轨迹，区分过期、来源缺失和环境变化，按用户核对的版本提交决定。
 * @updated 2027-01-01T02:11:00+08:00
 */
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useRef, useState } from 'react';
import type { ExperienceView } from '@shared/memory/experience';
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
import { useMemoryExperience } from '@/use-query/memory/use-memory-experience';
import { useUpdateMemoryExperience } from '@/use-query/memory/use-update-memory-experience';

const SkillEvolution = lazy(() => import('./skill-evolution'));

type Entry = ExperienceView['entries'][number];
type Review = { revision: number } & (
  | { action: 'enable' | 'disable' }
  | { action: 'accept' | 'dismiss' | 'forget'; entry: Entry }
);

function Evidence({ entry, expanded = false }: { entry: Entry; expanded?: boolean }) {
  const { t, locale } = useUiTranslation('chat');
  const time = new Date(entry.verifiedAt).toLocaleString(locale);
  const cause = t(`experience.cause.${entry.cause}`);
  const repair = t(`experience.repair.${entry.repair}`);
  const source = (
    <div className="grid gap-1 text-xs [overflow-wrap:anywhere]">
      <p>{t('experience.session', { id: entry.sessionId })}</p>
      <p>{t('experience.run', { id: entry.runId })}</p>
      <ol className="grid gap-1">
        <li>
          {t('experience.failure', { cause })} · <code>{entry.failureId}</code>
        </li>
        <li>
          {t('experience.repairStep', { repair })} · <code>{entry.repairId}</code>
        </li>
        <li>
          {t('experience.proof')} · <code>{entry.verificationId}</code>
        </li>
      </ol>
    </div>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">
          {entry.manager} · {entry.check} · {cause}
        </h3>
        <span className="text-xs text-muted-foreground">
          {t(entry.confirmed ? 'experience.confirmed' : 'experience.candidate')}
        </span>
      </div>
      <p>
        {repair} · {t('experience.verified', { time })}
      </p>
      <p className="text-xs text-muted-foreground">{t(`experience.status.${entry.status}`)}</p>
      {expanded ? (
        source
      ) : (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">
            {t('experience.source')}
          </summary>
          {source}
        </details>
      )}
    </>
  );
}

function ExperienceList({
  view,
  review,
  disabled,
}: {
  view: ExperienceView;
  review: (intent: Review) => void;
  disabled: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const { revision, enabled } = view;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{t(enabled ? 'experience.enabled' : 'experience.disabled')}</h3>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => review({ revision, action: enabled ? 'disable' : 'enable' })}
        >
          {t(enabled ? 'experience.disable' : 'experience.enable')}
        </Button>
      </div>
      {!view.entries.length && <p className="text-muted-foreground">{t('experience.empty')}</p>}
      {view.entries.map((entry) => (
        <div key={entry.id} className="grid gap-2 border-t pt-3">
          <Evidence entry={entry} />
          <div className="flex flex-wrap gap-2">
            {!entry.confirmed && entry.status === 'current' && (
              <Button
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => review({ action: 'accept', entry, revision })}
              >
                {t('experience.accept')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() =>
                review({ action: entry.confirmed ? 'forget' : 'dismiss', entry, revision })
              }
            >
              {t(entry.confirmed ? 'experience.forget' : 'experience.dismiss')}
            </Button>
          </div>
        </div>
      ))}
    </>
  );
}

function ReviewSummary({ review }: { review: Review }) {
  const { t } = useUiTranslation('chat');
  if (!('entry' in review))
    return (
      <>
        <p>{t(review.action === 'enable' ? 'experience.start' : 'experience.stop')}</p>
        {review.action === 'enable' && <p>{t('experience.validity')}</p>}
      </>
    );
  return (
    <>
      <Evidence entry={review.entry} expanded />
      <p className="font-medium">
        {t(
          review.action === 'accept'
            ? 'experience.verify'
            : review.action === 'dismiss'
              ? 'experience.rejectHint'
              : 'experience.forgetHint',
        )}
      </p>
      {review.action === 'accept' && (
        <p className="text-muted-foreground">{t('experience.validity')}</p>
      )}
    </>
  );
}

export default function ExperienceDialog({
  projectId,
  onClose,
  onRestoreFocus,
}: {
  projectId: string;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const navigate = useNavigate();
  const title = useRef<HTMLHeadingElement>(null);
  const [review, setReview] = useState<Review>();
  const [skills, setSkills] = useState(false);
  const evolution = useRef<{ back: () => void }>(null);
  const query = useMemoryExperience(projectId);
  const update = useUpdateMemoryExperience(projectId);
  const busy = update.isPending || query.isFetching;
  const stale = update.error instanceof ApiError && update.error.status === 409;
  function close() {
    if (update.isPending) return;
    if (skills) {
      if (evolution.current) evolution.current.back();
      else setSkills(false);
      return;
    }
    if (review) setReview(undefined);
    else onClose();
  }
  async function refresh() {
    const next = await query.refetch();
    if (next.isSuccess) update.reset();
  }
  function confirm() {
    if (!review || busy) return;
    const base = { revision: review.revision, confirmed: true } as const;
    update.mutate(
      'entry' in review
        ? { ...base, action: review.action, id: review.entry.id }
        : { ...base, action: review.action },
      {
        onSettled() {
          setReview(undefined);
        },
      },
    );
  }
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
        {skills ? (
          <Suspense
            fallback={
              <DialogHeader>
                <DialogTitle>{t('evolution.title')}</DialogTitle>
                <DialogDescription>{t('evolution.loading')}</DialogDescription>
              </DialogHeader>
            }
          >
            <SkillEvolution ref={evolution} projectId={projectId} onBack={() => setSkills(false)} />
          </Suspense>
        ) : (
          <>
            <DialogHeader className="shrink-0">
              <DialogTitle ref={title} tabIndex={-1} className="outline-none">
                {t('experience.title')}
              </DialogTitle>
              <DialogDescription>{t('experience.description')}</DialogDescription>
            </DialogHeader>
            <div
              key={review?.action ?? 'list'}
              className="grid min-h-0 gap-3 overflow-y-auto px-1 text-sm"
            >
              {review ? (
                <>
                  <ReviewSummary review={review} />
                  {'entry' in review && review.entry.status !== 'missing' && (
                    <Button
                      disabled={busy}
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const { sessionId, runId } = review.entry;
                        void navigate({
                          to: '/sessions/$sessionId/trace/$runId',
                          params: { sessionId, runId },
                        });
                        onClose();
                      }}
                    >
                      {t('experience.openTrace')}
                    </Button>
                  )}
                </>
              ) : (
                <>
                  {query.isFetching && <p role="status">{t('experience.loading')}</p>}
                  {(query.isError || update.isError) && (
                    <p role="alert" className="text-destructive">
                      {t(stale ? 'experience.stale' : 'experience.failed')}
                    </p>
                  )}
                  {query.data && (
                    <ExperienceList
                      view={query.data}
                      review={setReview}
                      disabled={busy || query.isError || update.isError}
                    />
                  )}
                </>
              )}
            </div>
            <DialogFooter key={'actions-' + (review?.action ?? 'list')} className="shrink-0">
              {review ? (
                <>
                  <Button variant="outline" disabled={update.isPending} onClick={close}>
                    {t('review.cancel')}
                  </Button>
                  <Button disabled={busy} onClick={confirm}>
                    {t(
                      update.isPending
                        ? 'personal.saving'
                        : review.action === 'dismiss'
                          ? 'experience.confirm.dismiss'
                          : `learning.confirm.${review.action}`,
                    )}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" disabled={busy} onClick={() => setSkills(true)}>
                    {t('evolution.title')}
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => void refresh()}>
                    {t('learning.refresh')}
                  </Button>
                  <Button onClick={close}>{t('personal.close')}</Button>
                </>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
