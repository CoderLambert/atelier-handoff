/**
 * @file 展示分支对比 AI 预审检查清单与一键发送 AI 会话入口。
 * @implementation 使用 Badge 语义变体与主题 token 渲染检查项与受影响文件路径，所有可见文案通过 useUiTranslation('git') 驱动。
 * @updated 2026-12-29T21:40:00-06:00
 */
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type {
  CompareAiReviewChecklistSeverity,
  CompareAiReviewResponse,
} from '@/use-query/git/use-git-compare-ai-review';

export interface ComparePreReviewPanelProps {
  data: CompareAiReviewResponse;
  onSendToAi?: (promptContext: string) => void;
}

const SEVERITY_BADGE_VARIANT: Record<
  CompareAiReviewChecklistSeverity,
  'destructive' | 'warning' | 'secondary'
> = {
  high: 'destructive',
  medium: 'warning',
  info: 'secondary',
};

export function ComparePreReviewPanel({ data, onSendToAi }: ComparePreReviewPanelProps) {
  const { t } = useUiTranslation('git');

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 text-card-foreground"
      aria-label={t('aiReview.panelTitle')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-sm font-medium">{t('aiReview.panelTitle')}</h3>
          <p className="text-xs tabular-nums text-muted-foreground">
            {t('aiReview.summaryStats', {
              baseRef: data.baseRef,
              headRef: data.headRef,
              files: data.fileCount,
              added: data.totalAdded,
              removed: data.totalRemoved,
            })}
          </p>
        </div>
        {onSendToAi ? (
          <Button size="sm" variant="default" onClick={() => onSendToAi(data.promptContext)}>
            {t('aiReview.sendToAi')}
          </Button>
        ) : null}
      </div>

      {data.checklist.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('aiReview.emptyChecklist')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.checklist.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-1.5 rounded-md border border-border bg-background p-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={SEVERITY_BADGE_VARIANT[item.severity]}>
                  {t(`aiReview.severity.${item.severity}`)}
                </Badge>
                <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t(`aiReview.category.${item.category}`)}
                </span>
                <span className="text-xs font-medium text-foreground">{item.title}</span>
              </div>
              <p className="text-xs text-muted-foreground">{item.detail}</p>
              {item.paths.length > 0 ? (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {item.paths.map((path) => (
                    <code
                      key={path}
                      className="break-all rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-foreground"
                    >
                      {path}
                    </code>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
