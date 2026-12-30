/**
 * @file 渲染消息流中的单轮专家顾问只读快照胶囊。
 * @implementation 展示该轮实际生效的专家名称、只读或执行模式、组合审查标识及内容短哈希，便于回溯与重试核对。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Eye, Layers, UserCheck, Wrench } from 'lucide-react';
import type { RunAdvisorSnapshot } from '@shared/advisors';
import { useUiTranslation } from '@/i18n';
import { formatAdvisorSnapshotTooltip } from '../advisor-ui-model';
import { AppTooltip } from '@components/ui/tooltip';

export function AdvisorSnapshotPill({ advisor }: { advisor: RunAdvisorSnapshot }) {
  const { t } = useUiTranslation('chat');
  const isAdvisory = advisor.mode === 'advisory';
  const modeLabel = isAdvisory ? t('advisors.modeAdvisory') : t('advisors.modeExecution');
  const shortHash = advisor.hash.slice(0, 7);
  const memberCount = advisor.members?.length ?? 0;

  return (
    <AppTooltip content={formatAdvisorSnapshotTooltip(advisor, modeLabel)}>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-xs text-foreground">
        <UserCheck aria-hidden="true" className="size-3 shrink-0 text-primary" />
        <span className="font-medium">{advisor.name}</span>
        {memberCount > 0 ? (
          <span className="inline-flex items-center gap-0.5 rounded-sm bg-selected px-1 text-2xs text-foreground">
            <Layers aria-hidden="true" className="size-2.5" />
            <span>{t('advisors.compositeBadge', { count: memberCount })}</span>
          </span>
        ) : null}
        <span className="inline-flex items-center gap-0.5 text-muted-foreground">
          {isAdvisory ? (
            <Eye aria-hidden="true" className="size-3" />
          ) : (
            <Wrench aria-hidden="true" className="size-3" />
          )}
          <span>{modeLabel}</span>
        </span>
        <span className="font-mono text-muted-foreground">#{shortHash}</span>
      </span>
    </AppTooltip>
  );
}
