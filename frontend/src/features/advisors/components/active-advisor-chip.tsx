/**
 * @file 渲染输入区顶部的内嵌圆角专家顾问挂载条与宽版结构化清单弹窗。
 * @implementation 展示当前专家名称、模式徽标、快捷清单预览、切换入口及移除按钮，不影响已发出或排队中的消息。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useState } from 'react';
import { ArrowLeftRight, ChevronDown, Eye, Layers, UserCheck, Wrench, X } from 'lucide-react';
import type { AdvisorCatalogItem } from '@shared/advisors';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useUiTranslation } from '@/i18n';
import { AdvisorCopyPromptButton } from './advisor-copy-prompt-button';
import { AdvisorDetailSections } from './advisor-detail-content';
import { AppTooltip } from '@components/ui/tooltip';

export function ActiveAdvisorChip({
  advisor,
  catalogItems,
  onRemove,
  onSwitch,
}: {
  advisor: AdvisorCatalogItem;
  catalogItems?: readonly AdvisorCatalogItem[];
  onRemove: () => void;
  onSwitch?: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const [checklistOpen, setChecklistOpen] = useState(false);
  const isAdvisory = advisor.mode === 'advisory';

  return (
    <div className="-mt-1 mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-sidebar/80 px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
          <UserCheck aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
          <span className="truncate font-semibold">{advisor.name}</span>
          <Badge
            variant={isAdvisory ? 'secondary' : 'default'}
            className="h-5 gap-1 rounded-md px-1.5 py-0 text-2xs font-normal"
          >
            {isAdvisory ? (
              <Eye aria-hidden="true" className="size-3" />
            ) : (
              <Wrench aria-hidden="true" className="size-3" />
            )}
            <span>{isAdvisory ? t('advisors.modeAdvisory') : t('advisors.modeExecution')}</span>
          </Badge>
          {advisor.members?.length ? (
            <Badge
              variant="outline"
              className="h-5 gap-1 rounded-md px-1.5 py-0 text-2xs font-normal"
            >
              <Layers aria-hidden="true" className="size-3" />
              <span>{t('advisors.compositeBadge', { count: advisor.members.length })}</span>
            </Badge>
          ) : null}
          {advisor.source !== 'builtin' ? (
            <Badge variant="outline" className="h-5 rounded-md px-1.5 py-0 text-2xs">
              {advisor.source === 'project'
                ? t('advisors.sourceProject')
                : t('advisors.sourceUser')}
            </Badge>
          ) : null}
        </div>

        <Popover open={checklistOpen} onOpenChange={setChecklistOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <span>{t('advisors.viewChecklist')}</span>
              <ChevronDown aria-hidden="true" className="size-3" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            side="top"
            sideOffset={10}
            className="w-[min(520px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-popover p-0 shadow-(--ui-shadow-overlay)"
          >
            <div className="border-b border-border-subtle px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{advisor.name}</span>
                    <Badge
                      variant={isAdvisory ? 'secondary' : 'default'}
                      className="rounded-md px-2 py-0.5 text-2xs font-normal"
                    >
                      {isAdvisory
                        ? t('advisors.modeAdvisoryDetail')
                        : t('advisors.modeExecutionDetail')}
                    </Badge>
                    <span className="rounded-md bg-sidebar px-2 py-0.5 text-2xs text-muted-foreground">
                      {t('advisors.tokenEstimate', { count: advisor.estimatedTokens })}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {advisor.summary}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <AdvisorCopyPromptButton
                    advisor={advisor}
                    catalogItems={catalogItems}
                    className="h-7 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs"
                  />
                  {onSwitch ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setChecklistOpen(false);
                        requestAnimationFrame(() => onSwitch());
                      }}
                      className="h-7 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs"
                    >
                      <ArrowLeftRight aria-hidden="true" className="size-3" />
                      <span>{t('advisors.switchAdvisor')}</span>
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="max-h-[360px] overflow-y-auto px-5 py-4">
              <AdvisorDetailSections
                advisor={advisor}
                catalogItems={catalogItems}
                showMission={false}
              />
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden text-xs text-muted-foreground sm:inline">
          {t('advisors.nextTurnHint')}
        </span>
        <AppTooltip content={t('advisors.remove')}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('advisors.remove')}
            onClick={onRemove}
            className="size-6 shrink-0 rounded-full"
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        </AppTooltip>
      </div>
    </div>
  );
}
