/**
 * @file 单文件变更预览的只读模型审查入口。
 * @implementation 显式发送本层完整补丁，仅展示通过校验的摘要、位置和证据；刷新中隐藏结果，文本变化即废弃，不关联提交或审阅标记。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useSubagentPreview } from '@/use-query/subagents/use-subagent-preview';

export function DiffReview({
  projectId,
  diff,
  refreshing,
}: {
  projectId: string;
  diff: string;
  refreshing: boolean;
}) {
  const { t } = useUiTranslation('git');
  const source = useMemo(() => ({ operationId: 'review-diff' as const, input: { diff } }), [diff]);
  const review = useSubagentPreview(projectId, source, 'diff');
  const output =
    !refreshing && review.result?.operationId === 'review-diff' ? review.result.output : undefined;
  const error = review.expired
    ? t('diff.review.expired')
    : review.invalid
      ? t('diff.review.invalid')
      : review.failed
        ? t('diff.review.failed')
        : null;

  return (
    <section className="max-h-[min(28vh,15rem)] overflow-y-auto border-b border-border bg-card px-3 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {review.pending ? (
          <>
            <span role="status">{t('diff.review.pending')}</span>
            <Button type="button" size="xs" variant="outline" onClick={review.clear}>
              {t('actions.cancel')}
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={refreshing}
            onClick={review.start}
          >
            <Sparkles aria-hidden="true" />
            {t('diff.review.start')}
          </Button>
        )}
        <span className="text-muted-foreground">{t('diff.review.notice')}</span>
        {(review.result || error) && (
          <Button type="button" size="xs" variant="ghost" onClick={review.clear}>
            {t('board.close')}
          </Button>
        )}
      </div>
      {error && (
        <p className="mt-2 text-destructive" role="alert">
          {error}
        </p>
      )}
      {output && (
        <div className="mt-2 flex flex-col gap-2 break-words leading-relaxed">
          <p role="status" className="whitespace-pre-wrap">
            {output.summary}
          </p>
          {output.findings.length === 0 ? (
            <p className="text-muted-foreground">{t('diff.review.empty')}</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {output.findings.map((finding, index) => (
                <li key={index} className="border-t border-border pt-2">
                  <bdi className="font-mono tabular-nums">
                    {finding.path}:{finding.line}
                  </bdi>
                  <p className="whitespace-pre-wrap">{finding.message}</p>
                  <span className="text-muted-foreground">{t('diff.review.evidence')} </span>
                  <code className="whitespace-pre-wrap">{finding.evidence}</code>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
