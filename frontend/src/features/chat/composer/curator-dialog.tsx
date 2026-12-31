/**
 * @file 展示项目内知识整理建议、失效经验和受管 Skill 维护操作。
 * @implementation 按需检查来源，限定保护与归档状态转换；绑定审批时看到的版本及正文，过期隐藏旧内容并要求刷新。
 * @updated 2027-01-01T02:18:30+08:00
 */
import { useRef, useState } from 'react';
import type { CuratorAction, CuratorView } from '@shared/memory/curator';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogTitle,
} from '@components/ui/dialog';
import { ApiError } from '@/api/client';
import { useUiTranslation } from '@/i18n';
import { useCurator } from '@/use-query/memory/use-curator';
import { useUpdateCurator } from '@/use-query/memory/use-update-curator';

type Skill = CuratorView['skills'][number];
type Action = CuratorAction['action'];
type Review = Pick<CuratorView, 'revision' | 'snapshot'> & { skill: Skill; action: Action };

function allowed(skill: Skill): Action[] {
  if (!skill.managed) return [];
  if (skill.archived) return skill.pinned ? [] : ['restore'];
  return skill.pinned ? ['unpin'] : ['pin', 'archive'];
}

function SkillRecord({ skill }: { skill: Skill }) {
  const { t, locale } = useUiTranslation('chat');
  return (
    <>
      <p className="font-medium">
        {skill.name} · {t('evolution.version', { version: skill.version })}
      </p>
      <p className="text-xs text-muted-foreground">
        {t('curator.uses', { count: skill.uses })}
        {skill.lastUsedAt !== null && (
          <>
            {' '}
            · {t('curator.lastUse', { time: new Date(skill.lastUsedAt).toLocaleString(locale) })}
          </>
        )}
        {skill.idle && <> · {t('curator.idle')}</>}
      </p>
      {!skill.managed ? (
        <p>{t('curator.readOnly')}</p>
      ) : skill.archived ? (
        <p>{t('evolution.archived')}</p>
      ) : skill.pinned ? (
        <p>{t('curator.pinned')}</p>
      ) : null}
    </>
  );
}

function CuratorList({ view, review }: { view: CuratorView; review: (next: Review) => void }) {
  const { t, locale } = useUiTranslation('chat');
  const { findings, experiences, skills, revision, snapshot } = view;
  return (
    <>
      {!view.available && <p className="text-muted-foreground">{t('curator.unavailable')}</p>}
      {view.partial && <p className="text-muted-foreground">{t('curator.partial')}</p>}
      {!findings.length && !experiences.length && !skills.length && <p>{t('curator.empty')}</p>}
      {skills.length > 0 && (
        <>
          <h3 className="font-medium">{t('curator.skills')}</h3>
          <p className="text-xs text-muted-foreground">{t('curator.usage')}</p>
          {skills.map((skill) => (
            <div
              key={skill.id}
              role="group"
              aria-label={skill.name}
              className="grid gap-1 border-t pt-3"
            >
              <SkillRecord skill={skill} />
              {skill.managed && (
                <div className="flex flex-wrap gap-2">
                  {allowed(skill).map((action) => (
                    <Button
                      key={action}
                      size="sm"
                      variant="outline"
                      onClick={() => review({ revision, snapshot, skill, action })}
                    >
                      {t(`curator.${action}`)}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {findings.length > 0 && (
        <>
          <h3 className="font-medium">{t('curator.findings')}</h3>
          {findings.map((finding, index) => (
            <div key={`${finding.kind}-${index}`} className="grid gap-1 border-t pt-3">
              <p className="text-xs text-muted-foreground">
                {t(`curator.${finding.kind}`)}
                {finding.pinned && <> · {t('curator.pinnedFinding')}</>}
              </p>
              <ul className="list-disc pl-5">
                <li>{finding.left}</li>
                <li>{finding.right}</li>
              </ul>
            </div>
          ))}
        </>
      )}
      {experiences.length > 0 && (
        <>
          <h3 className="font-medium">{t('curator.experiences')}</h3>
          {experiences.map((item) => (
            <div key={item.runId} className="grid gap-1 border-t pt-3">
              <p>{t(`experience.status.${item.status}`)}</p>
              <p className="text-xs text-muted-foreground">
                {t('experience.verified', {
                  time: new Date(item.verifiedAt).toLocaleString(locale),
                })}
              </p>
              <p className="text-xs">
                {t('experience.session', { id: item.sessionId })} ·{' '}
                {t('experience.run', { id: item.runId })}
              </p>
            </div>
          ))}
        </>
      )}
    </>
  );
}

export default function CuratorDialog({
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
  const [review, setReview] = useState<Review>();
  const [approved, setApproved] = useState(false);
  const query = useCurator(projectId);
  const update = useUpdateCurator(projectId);
  const busy = update.isPending || query.isFetching;
  const failed = query.isError || update.isError;
  const error = query.error ?? update.error;
  const stale = error instanceof ApiError && error.status === 409;
  function cancel() {
    setApproved(false);
    setReview(undefined);
  }
  function close() {
    if (update.isPending) return;
    if (review) cancel();
    else onClose();
  }
  async function refresh() {
    const result = await query.refetch();
    if (result.isSuccess) update.reset();
  }
  function confirm() {
    if (!review || !approved || busy || failed || !allowed(review.skill).includes(review.action))
      return;
    const { action, snapshot, revision, skill } = review;
    update.mutate(
      { action, snapshot, revision, id: skill.id, confirmed: true, global: true },
      { onSettled: cancel },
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
        <DialogHeader className="shrink-0">
          <DialogTitle ref={title} tabIndex={-1} className="outline-none">
            {t('curator.title')}
          </DialogTitle>
          <DialogDescription>
            {t(review ? `curator.effect.${review.action}` : 'curator.description')}
          </DialogDescription>
        </DialogHeader>
        <div
          key={review?.action ?? 'list'}
          className="grid min-h-0 gap-3 overflow-y-auto px-1 text-sm [overflow-wrap:anywhere]"
        >
          {review ? (
            <>
              <SkillRecord skill={review.skill} />
              <p className="whitespace-pre-wrap">{review.skill.body}</p>
            </>
          ) : query.isFetching ? (
            <p role="status">{t('curator.loading')}</p>
          ) : failed ? (
            <p role="alert" className="text-destructive">
              {t(stale ? 'curator.stale' : 'curator.failed')}
            </p>
          ) : (
            query.data && (
              <>
                {update.isSuccess && <p role="status">{t('curator.saved')}</p>}
                <CuratorList view={query.data} review={setReview} />
              </>
            )
          )}
        </div>
        {review && (
          <label className="flex items-start gap-2 pt-3 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={approved}
              onCheckedChange={setApproved}
              disabled={busy}
            />
            {t('evolution.agreeUndo')}
          </label>
        )}
        <DialogFooter key={`footer-${review?.action ?? 'list'}`} className="shrink-0">
          {review ? (
            <>
              <Button variant="outline" disabled={update.isPending} onClick={close}>
                {t('review.cancel')}
              </Button>
              <Button disabled={!approved || busy || failed} onClick={confirm}>
                {t(
                  update.isPending
                    ? 'personal.saving'
                    : review.action === 'archive'
                      ? 'evolution.confirmArchive'
                      : `curator.confirm.${review.action}`,
                )}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => void refresh()}>
                {t('learning.refresh')}
              </Button>
              <Button onClick={close}>{t('personal.close')}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
