/**
 * @file 设计文档 Git Diff 增量派发草案审阅面板。
 * @implementation 从 branch-wave-dialog.tsx 拆出独立子视图，负责展示受影响分支匹配理由、可编辑增量 Prompt 与批量下发操作。
 * @updated 2026-12-26T12:36:00+08:00
 */
import type { PlanDesignDocDiffResponse } from '@shared/branch-orchestration';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { Send } from 'lucide-react';

export interface DocDiffPlanPanelProps {
  readonly plan: PlanDesignDocDiffResponse;
  readonly selectedByTaskId: Readonly<Record<string, boolean>>;
  readonly promptsByTaskId: Readonly<Record<string, string>>;
  readonly isDispatching: boolean;
  readonly onToggleTask: (taskId: string) => void;
  readonly onChangePrompt: (taskId: string, value: string) => void;
  readonly onDispatch: () => void;
  readonly onDismiss: () => void;
}

export function DocDiffPlanPanel({
  plan,
  selectedByTaskId,
  promptsByTaskId,
  isDispatching,
  onToggleTask,
  onChangePrompt,
  onDispatch,
  onDismiss,
}: DocDiffPlanPanelProps) {
  const { t } = useUiTranslation('browser');
  const selectedCount = plan.drafts.filter((d) => selectedByTaskId[d.taskId]).length;

  return (
    <div className="rounded-md border border-border bg-muted/20 p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="font-medium">{t('branchWaves.docDiffHeading')}</div>
          <div className="text-muted-foreground">{plan.diffSummary}</div>
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={onDismiss}>
          {t('branchWaves.cancelAction')}
        </Button>
      </div>
      {plan.drafts.length > 0 ? (
        <div className="space-y-2">
          {plan.drafts.map((draft) => {
            const selected = Boolean(selectedByTaskId[draft.taskId]);
            return (
              <div
                key={draft.taskId}
                className="rounded border border-border bg-background p-2 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <Button
                      type="button"
                      size="xs"
                      variant={selected ? 'secondary' : 'outline'}
                      aria-pressed={selected}
                      onClick={() => onToggleTask(draft.taskId)}
                    >
                      {draft.branchName}
                    </Button>
                    <span className="text-muted-foreground truncate">
                      {draft.matchedReasons.join(' · ')}
                    </span>
                  </div>
                  <Badge variant="outline" className="tabular-nums whitespace-nowrap shrink-0">
                    {t('branchWaves.turnsBadge', {
                      current: draft.currentTurnCount,
                      max: draft.currentMaxTurns,
                    })}
                  </Badge>
                </div>
                {selected ? (
                  <Textarea
                    rows={3}
                    aria-label={t('branchWaves.docDeltaPromptLabel', {
                      branch: draft.branchName,
                    })}
                    className="text-xs font-mono"
                    value={promptsByTaskId[draft.taskId] ?? draft.suggestedPrompt}
                    onChange={(e) => onChangePrompt(draft.taskId, e.target.value)}
                  />
                ) : null}
              </div>
            );
          })}
          <div className="flex justify-end">
            <Button
              type="button"
              size="xs"
              disabled={isDispatching || selectedCount === 0}
              onClick={onDispatch}
            >
              <Send className="h-3 w-3 mr-1" aria-hidden="true" />
              {isDispatching
                ? t('branchWaves.dispatchingDocDelta')
                : t('branchWaves.dispatchDocDelta', { count: selectedCount })}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
