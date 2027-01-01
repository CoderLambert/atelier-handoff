/**
 * @file 在任务经验窗口中按需审核生成 Skill、保护同名项和撤销历史版本。
 * @implementation 按项目和语言绑定不可变快照，修改正文重置授权，过期阻止提交并保留草稿供复制。
 * @updated 2027-01-01T02:08:00+08:00
 */
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type {
  SkillEvolutionView,
  SkillProposal,
  SkillEvolutionAction,
} from '@shared/memory/skill-evolution';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import { DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@components/ui/dialog';
import { ApiError } from '@/api/client';
import { useUiTranslation } from '@/i18n';
import { useSkillEvolution } from '@/use-query/memory/use-skill-evolution';
import { useUpdateSkillEvolution } from '@/use-query/memory/use-update-skill-evolution';
import { canPublish, ProposalDetails, VersionDetails } from './skill-evolution-details';

type History = SkillEvolutionView['history'][number];
type Selected = { view: SkillEvolutionView; locale: 'zh' | 'en' } & (
  | { kind: 'proposal'; item: SkillProposal }
  | { kind: 'history'; item: History }
);
type Phase = 'review' | 'discard' | 'reject';

function SkillList({
  view,
  openProposal,
  openHistory,
  disabled,
}: {
  view: SkillEvolutionView;
  openProposal: (item: SkillProposal) => void;
  openHistory: (item: History) => void;
  disabled: boolean;
}) {
  const { t } = useUiTranslation('chat');
  return (
    <>
      <h3 className="font-medium">{t('evolution.proposals')}</h3>
      {!view.proposals.length && <p className="text-muted-foreground">{t('evolution.empty')}</p>}
      {view.proposals.map((item) => (
        <div key={item.key} className="grid gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              {item.name} · {t(`evolution.${item.kind}`)}
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => openProposal(item)}
            >
              {t('evolution.review')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(`evolution.source.${item.source}`)} · {item.description}
          </p>
        </div>
      ))}
      {view.history.length > 0 && <h3 className="font-medium">{t('evolution.history')}</h3>}
      {view.history.map((item) => (
        <div key={item.id} className="flex flex-wrap items-center justify-between gap-2">
          <p>
            {item.name} · {t('evolution.version', { version: item.version })}
            {item.archived && <> · {t('evolution.archived')}</>}
          </p>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => openHistory(item)}>
            {t('evolution.versions')}
          </Button>
        </div>
      ))}
    </>
  );
}

export default function SkillEvolution({
  projectId,
  onBack,
  ref,
}: {
  projectId: string;
  onBack: () => void;
  ref: Ref<{ back: () => void }>;
}) {
  const { t, locale: uiLocale } = useUiTranslation('chat');
  const locale = uiLocale === 'en' ? 'en' : 'zh';
  const [selected, setSelected] = useState<Selected>();
  const requestLocale = selected?.locale ?? locale;
  const query = useSkillEvolution(projectId, requestLocale);
  const update = useUpdateSkillEvolution(projectId, requestLocale);
  const [phase, setPhase] = useState<Phase>('review');
  const [body, setBody] = useState('');
  const [approved, setApproved] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const busy = update.isPending;
  const view = query.data;
  const stale =
    selected &&
    ((selected.locale !== locale && !busy) ||
      selected.view.snapshot !== view?.snapshot ||
      selected.view.revision !== view?.revision ||
      (update.error instanceof ApiError && update.error.status === 409));
  const proposal = selected?.kind === 'proposal' ? selected.item : undefined;
  const history = selected?.kind === 'history' ? selected.item : undefined;
  const publish = proposal && canPublish(proposal);
  const undo = history && history.editable && !history.archived;
  const blocked = busy || Boolean(stale) || query.isFetching || query.isError;
  const invalid = update.error instanceof ApiError && update.error.code === 'MEMORY_SKILL_TEXT';
  const problem = stale
    ? 'evolution.stale'
    : update.isError
      ? invalid
        ? 'evolution.invalid'
        : 'evolution.error'
      : undefined;

  useLayoutEffect(() => {
    title.current?.focus();
  }, [selected, phase]);
  function list() {
    setSelected(undefined);
    setPhase('review');
    setApproved(false);
    setBody('');
  }
  function back() {
    if (busy) return;
    if (!selected) {
      onBack();
      return;
    }
    if (phase !== 'review') {
      setPhase('review');
      return;
    }
    if (proposal && body !== proposal.draft) setPhase('discard');
    else list();
  }
  useImperativeHandle(ref, () => ({ back }));
  function submit() {
    if (blocked || !selected) return;
    const { revision, snapshot } = selected.view;
    const base = { revision, snapshot, confirmed: true } as const;
    let input: SkillEvolutionAction;
    if (phase === 'reject' && proposal) input = { ...base, action: 'reject', key: proposal.key };
    else if (
      phase === 'review' &&
      approved &&
      publish &&
      body.trim() &&
      body.trim() !== proposal.before
    )
      input = { ...base, action: 'approve', key: proposal.key, body: body.trim(), global: true };
    else if (phase === 'review' && approved && undo)
      input = { ...base, action: 'undo', id: history.id, global: true };
    else return;
    update.mutate(input, { onSuccess: list, onError: () => setApproved(false) });
  }
  async function refresh() {
    const next = await query.refetch();
    if (next.isSuccess) update.reset();
  }
  return (
    <>
      <DialogHeader className="shrink-0">
        <DialogTitle ref={title} tabIndex={-1} className="outline-none">
          {t('evolution.title')}
        </DialogTitle>
        <DialogDescription>{t('evolution.description')}</DialogDescription>
      </DialogHeader>
      <div
        key={selected ? phase : 'list'}
        className="grid min-h-0 gap-3 overflow-y-auto px-1 text-sm [overflow-wrap:anywhere]"
      >
        {query.isFetching && <p role="status">{t('evolution.loading')}</p>}
        {query.isError && (
          <p role="alert" className="text-destructive">
            {t('evolution.failed')}
          </p>
        )}
        {!selected && update.isSuccess && (
          <p role="status">
            {t(update.variables.action === 'reject' ? 'evolution.rejected' : 'evolution.saved')}
          </p>
        )}
        {!selected && view && (
          <SkillList
            view={view}
            disabled={query.isFetching || query.isError || update.isError}
            openProposal={(item) => {
              update.reset();
              setBody(item.draft);
              setSelected({ kind: 'proposal', item, view, locale });
            }}
            openHistory={(item) => {
              update.reset();
              setSelected({ kind: 'history', item, view, locale });
            }}
          />
        )}
        {phase === 'review' && proposal && (
          <ProposalDetails
            proposal={proposal}
            body={body}
            disabled={busy}
            edit={(value) => {
              setBody(value);
              setApproved(false);
              if (invalid) update.reset();
            }}
          />
        )}
        {phase === 'review' && history && <VersionDetails item={history} />}
        {phase === 'discard' && <p role="alert">{t('personal.unsaved')}</p>}
        {phase === 'reject' && <p>{t('evolution.rejectHint')}</p>}
      </div>
      {problem && phase !== 'discard' && (
        <p role="alert" className="text-sm text-destructive">
          {t(problem)}
        </p>
      )}
      {phase === 'review' && (publish || undo) && (
        <label className="flex items-start gap-2 pt-3 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={approved}
            onCheckedChange={setApproved}
            disabled={blocked}
          />
          {t(publish ? 'evolution.consent' : 'evolution.agreeUndo')}
        </label>
      )}
      <DialogFooter key={selected ? phase + '-actions' : 'main'} className="shrink-0">
        {!selected ? (
          <>
            <Button variant="outline" onClick={() => void refresh()} disabled={query.isFetching}>
              {t('learning.refresh')}
            </Button>
            <Button onClick={back}>{t('evolution.back')}</Button>
          </>
        ) : phase === 'discard' ? (
          <>
            <Button variant="outline" onClick={back}>
              {t('personal.back')}
            </Button>
            <Button variant="destructive" onClick={list}>
              {t('personal.discard')}
            </Button>
          </>
        ) : phase === 'reject' ? (
          <>
            <Button variant="outline" disabled={busy} onClick={back}>
              {t('review.cancel')}
            </Button>
            <Button disabled={blocked} variant="destructive" onClick={submit}>
              {t('experience.confirm.dismiss')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" disabled={busy} onClick={back}>
              {t('evolution.list')}
            </Button>
            {proposal && (
              <Button
                variant="ghost"
                disabled={blocked}
                onClick={() => {
                  setApproved(false);
                  setPhase('reject');
                }}
              >
                {t('experience.dismiss')}
              </Button>
            )}
            {publish && (
              <Button
                disabled={blocked || !approved || !body.trim() || body.trim() === proposal.before}
                onClick={submit}
              >
                {t(
                  proposal.kind === 'create'
                    ? 'evolution.confirmCreate'
                    : 'evolution.confirmUpdate',
                )}
              </Button>
            )}
            {undo && (
              <Button disabled={blocked || !approved} onClick={submit}>
                {t(history.before ? 'learning.confirm.undo' : 'evolution.confirmArchive')}
              </Button>
            )}
          </>
        )}
      </DialogFooter>
    </>
  );
}
