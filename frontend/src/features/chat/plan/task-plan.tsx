/**
 * @file 展示当前运行及历史消息中的任务清单。
 * @implementation 根据传入步骤展示完成数量和任务状态。输入区用按钮展开清单，历史清单随运行摘要展开。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useId, useState } from 'react';
import { Check, ChevronDown, Circle, CircleDot, ListChecks } from 'lucide-react';
import type { Step } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';

const statuses = {
  pending: { icon: Circle, labelKey: 'plan.pending' },
  in_progress: { icon: CircleDot, labelKey: 'plan.inProgress' },
  completed: { icon: Check, labelKey: 'plan.completed' },
} as const satisfies Record<Step['status'], { icon: typeof Circle; labelKey: string }>;

export function TaskPlan({
  steps,
  defaultOpen = false,
  embedded = false,
  compact = false,
}: {
  steps: readonly Step[];
  defaultOpen?: boolean;
  embedded?: boolean;
  compact?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const [manualOpen, setManualOpen] = useState<boolean>();
  const open = compact || embedded || (manualOpen ?? defaultOpen);
  const completed = steps.filter((step) => step.status === 'completed').length;
  const counts = { completed, count: steps.length };

  return (
    <div className="chat-task-plan">
      {compact ? null : embedded ? (
        <p className="run-history-section-label">
          {t('plan.label')}
          <span className="chat-task-plan-count">{t('plan.count', counts)}</span>
        </p>
      ) : (
        <Button
          className="chat-task-plan-toggle"
          data-preserve-scroll
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={id}
          aria-label={t('progress.planSummary', counts)}
          onClick={() => setManualOpen(!open)}
        >
          <ListChecks data-icon="inline-start" aria-hidden="true" />
          {t('plan.label')}
          <span className="chat-task-plan-count">{t('plan.count', counts)}</span>
          <ChevronDown
            className="chat-task-plan-chevron"
            data-icon="inline-end"
            aria-hidden="true"
          />
        </Button>
      )}
      <ul id={id} className="chat-task-plan-list" role="list" hidden={!open}>
        {open
          ? steps.map((step, index) => {
              const { icon: Icon, labelKey } = statuses[step.status];
              return (
                <li key={step.id ?? index} data-status={step.status}>
                  <Icon aria-hidden="true" />
                  <span className="chat-task-plan-text">
                    {step.id ? (
                      <span className="mr-1.5 text-xs text-muted-foreground">#{step.id}</span>
                    ) : null}
                    {step.content}
                    {step.owner ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        · {t('plan.owner', { owner: step.owner })}
                      </span>
                    ) : null}
                    {step.blockedBy?.length ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        ·{' '}
                        {t('plan.blockedBy', {
                          ids: step.blockedBy.map((dep) => `#${dep}`).join(', '),
                        })}
                      </span>
                    ) : null}
                  </span>
                  <span className="sr-only"> {t(labelKey)}</span>
                </li>
              );
            })
          : null}
      </ul>
    </div>
  );
}
