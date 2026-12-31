/**
 * @file 在受信项目记忆表单内呈现规则来源、授权与可编辑的复核建议。
 * @implementation 逐条对照来源范围和原文，显式确认后仅发一次网关复核；采用只更新草稿并保留保存检查。
 * @updated 2027-01-01T01:35:00+08:00
 */
import { useState } from 'react';
import type { RuleReviewProps, RuleReviewResult } from '@shared/memory/rule-review';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { Textarea } from '@components/ui/textarea';
import { canSend, type Snapshot } from './evidence';
import { useReviewGuard } from './use-review-guard';
import { useRuleReview } from './use-rule-review';

function Sources({ snapshot, result }: { snapshot: Snapshot; result?: RuleReviewResult }) {
  const { t } = useUiTranslation('chat');
  return (
    <ul className="grid max-h-64 gap-3 overflow-auto text-sm [overflow-wrap:anywhere]">
      {snapshot.preview.evidence.map((item) => {
        const finding = result?.findings.find((entry) => entry.evidenceId === item.id);
        return (
          <li key={item.id} className="grid gap-1">
            <p className="text-xs text-muted-foreground">
              {t(`review.kind.${item.kind}`)} · {t(`review.scope.${item.scope}`)}
            </p>
            <code className="text-xs">
              {item.source}
              {item.line > 0 ? `:${item.line}` : ''}
            </code>
            {item.paths.length > 0 && (
              <code className="text-xs text-muted-foreground">{item.paths.join(' · ')}</code>
            )}
            <blockquote className="whitespace-pre-wrap">{item.excerpt}</blockquote>
            {finding && (
              <div>
                <strong className="font-medium text-primary">
                  {t(`review.relation.${finding.relation}`)}
                </strong>
                <p>{finding.explanation}</p>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Suggestion({
  initial,
  apply,
  checking,
  close,
}: {
  initial: string;
  apply: (value: string, note: boolean) => void;
  checking: boolean;
  close: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const [value, setValue] = useState(initial);
  const blocked = checking || !value.trim();
  return (
    <>
      <label className="grid gap-1.5 font-medium">
        {t('review.edit')}
        <Textarea
          value={value}
          maxLength={2000}
          disabled={checking}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <p className="text-muted-foreground">{t('review.draftOnly')}</p>
      {checking && <p role="status">{t('review.checking')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={blocked} onClick={() => apply(value, false)}>
          {t('review.apply')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocked}
          onClick={() => apply(value, true)}
        >
          {t('review.note')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          {t('review.keep')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          {t('review.cancel')}
        </Button>
      </div>
    </>
  );
}

function DraftReview({
  form,
  adopt,
}: {
  form: RuleReviewProps;
  adopt: ReturnType<typeof useReviewGuard>['adopt'];
}) {
  const { t, locale } = useUiTranslation('chat');
  const { stage, close, preview, send, apply } = useRuleReview(
    form,
    locale === 'en' ? 'en' : 'zh',
    adopt,
  );
  if (stage.kind === 'closed')
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={form.disabled || !form.title.trim() || !form.content.trim()}
        onClick={preview}
      >
        {t('review.open')}
      </Button>
    );
  const data = stage.kind === 'preview' ? stage.snapshot.preview : undefined;
  return (
    <div className="grid min-w-0 gap-3 border-t pt-3 text-sm [overflow-wrap:anywhere]">
      {stage.kind === 'reading' && <p role="status">{t('review.reading')}</p>}
      {stage.kind === 'running' && <p role="status">{t('review.running')}</p>}
      {stage.kind === 'error' && (
        <p role="alert" className="text-destructive">
          {t(stage.error)}
        </p>
      )}
      {(stage.kind === 'preview' || stage.kind === 'result') && (
        <>
          <h3 className="font-medium">{t(data ? 'review.local' : 'review.evidence')}</h3>
          {stage.snapshot.preview.partial && (
            <p className="text-muted-foreground">{t('review.partial')}</p>
          )}
          {data && (
            <p role="status">
              {canSend(data)
                ? t('review.disclosure', { model: data.model })
                : t(
                    data.sensitive
                      ? 'review.sensitive'
                      : !data.evidence.length
                        ? 'review.empty'
                        : 'review.noModel',
                  )}
            </p>
          )}
          {!stage.snapshot.preview.sensitive && (
            <Sources
              snapshot={stage.snapshot}
              result={stage.kind === 'result' ? stage.result : undefined}
            />
          )}
        </>
      )}
      {stage.kind === 'result' && stage.retryError && (
        <p role="alert" className="text-destructive">
          {t(stage.retryError)}
        </p>
      )}
      {stage.kind === 'result' ? (
        <Suggestion
          initial={stage.result.suggestion}
          apply={apply}
          checking={stage.checking}
          close={close}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {data && canSend(data) && (
            <Button type="button" size="sm" onClick={send}>
              {t('review.send')}
            </Button>
          )}
          {(data || stage.kind === 'error') && (
            <Button type="button" size="sm" variant="outline" onClick={preview}>
              {t('review.refresh')}
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={close}>
            {t('review.cancel')}
          </Button>
        </div>
      )}
    </div>
  );
}

function ReviewPanel(props: RuleReviewProps) {
  const { t, locale } = useUiTranslation('chat');
  const guard = useReviewGuard(props);
  return (
    <section aria-label={t('review.open')} className="min-w-0">
      {guard.applied ? (
        <div className="grid gap-2 text-sm">
          <p role="status">
            {t(
              guard.checking
                ? 'review.checking'
                : guard.applied.note
                  ? 'review.asNote'
                  : 'review.applied',
            )}
          </p>
          {guard.error && (
            <p role="alert" className="text-destructive">
              {t(guard.error)} {t('review.blocked')}
            </p>
          )}
          <div className="flex">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={guard.discard}
              disabled={props.disabled || guard.checking}
            >
              {t('review.discard')}
            </Button>
          </div>
        </div>
      ) : (
        <DraftReview
          key={JSON.stringify([props.title, props.content, props.disabled, locale])}
          form={props}
          adopt={guard.adopt}
        />
      )}
    </section>
  );
}

export default function Panel(props: RuleReviewProps) {
  return <ReviewPanel key={JSON.stringify([props.projectId, props.id])} {...props} />;
}
