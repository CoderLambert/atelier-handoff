/**
 * @file 渲染输入区顶部的已挂载专家顾问 Chip 与清单快捷预览。
 * @implementation 展示当前专家名称、只读或执行状态徽标及独立移除按钮，不影响已发出或排队中的消息。
 * @updated 2026-12-11T04:44:00-08:00
 */
import { Eye, UserCheck, Wrench, X } from 'lucide-react';
import type { AdvisorCatalogItem } from '@shared/advisors';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useUiTranslation } from '@/i18n';

export function ActiveAdvisorChip({
  advisor,
  onRemove,
}: {
  advisor: AdvisorCatalogItem;
  onRemove: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const isAdvisory = advisor.mode === 'advisory';

  return (
    <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-sidebar px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-foreground">
          <UserCheck aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
          <span className="truncate">{advisor.name}</span>
          <Badge
            variant={isAdvisory ? 'secondary' : 'default'}
            className="gap-1 px-1.5 py-0 text-xs"
          >
            {isAdvisory ? (
              <Eye aria-hidden="true" className="size-3" />
            ) : (
              <Wrench aria-hidden="true" className="size-3" />
            )}
            <span>{isAdvisory ? t('advisors.modeAdvisory') : t('advisors.modeExecution')}</span>
          </Badge>
          {advisor.source !== 'builtin' ? (
            <Badge variant="outline" className="px-1.5 py-0 text-xs">
              {advisor.source === 'project'
                ? t('advisors.sourceProject')
                : t('advisors.sourceUser')}
            </Badge>
          ) : null}
        </div>

        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {t('advisors.viewChecklist')}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" side="top" className="w-80 space-y-2.5 p-3.5 text-xs">
            <div>
              <div className="font-semibold text-foreground">{advisor.name}</div>
              <div className="mt-0.5 text-muted-foreground">{advisor.summary}</div>
            </div>
            <div className="border-t border-border-subtle pt-2">
              <div className="mb-1 font-medium text-foreground">{t('advisors.criticalRules')}</div>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                {advisor.sections.criticalRules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>
            {advisor.sections.checklist.length ? (
              <div className="border-t border-border-subtle pt-2">
                <div className="mb-1 font-medium text-foreground">{t('advisors.checklist')}</div>
                <ul className="space-y-1 text-muted-foreground">
                  {advisor.sections.checklist.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </PopoverContent>
        </Popover>

        <span className="hidden truncate text-xs text-muted-foreground sm:inline">
          {t('advisors.nextTurnHint')}
        </span>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('advisors.remove')}
        title={t('advisors.remove')}
        onClick={onRemove}
        className="size-6 shrink-0"
      >
        <X aria-hidden="true" className="size-3.5" />
      </Button>
    </div>
  );
}
