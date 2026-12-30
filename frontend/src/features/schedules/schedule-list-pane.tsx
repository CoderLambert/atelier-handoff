/**
 * @file 渲染定时任务页面左侧的紧凑健康度任务列表侧栏。
 * @implementation 展示任务数量、空状态引导、健康度圆点、状态徽章、紧凑周期与悬停快跑按钮。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Bot, Play, Plus, Terminal } from 'lucide-react';
import type { ScheduledTask, ScheduleExecutorKind } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { EmptyState } from '@components/ui/empty-state';
import { translateDynamic, useUiTranslation } from '@/i18n';
import { formatScheduleSummary } from './card';
import {
  formatCompactCadence,
  formatRelativeCountdown,
  statusBadgeVariant,
} from './schedule-helpers';
import { AppTooltip } from '@components/ui/tooltip';

export interface ScheduleListPaneProps {
  tasks: readonly ScheduledTask[];
  loading: boolean;
  creating: boolean;
  activeKind: ScheduleExecutorKind;
  activeTaskId?: string;
  hasProjects: boolean;
  newButtonLabel: string;
  projectNames: ReadonlyMap<string, string>;
  runNowPending: boolean;
  formatDateTime: (iso: string) => string;
  onStartCreating: () => void;
  onSelectTask: (taskId: string) => void;
  onQuickRun: (taskId: string) => void;
}

export function ScheduleListPane({
  tasks,
  loading,
  creating,
  activeKind,
  activeTaskId,
  hasProjects,
  newButtonLabel,
  projectNames,
  runNowPending,
  formatDateTime,
  onStartCreating,
  onSelectTask,
  onQuickRun,
}: ScheduleListPaneProps) {
  const { t, locale } = useUiTranslation('schedules');

  return (
    <aside className="schedules-list-pane" aria-label={t('title')}>
      <div className="schedules-list-header">
        <span className="schedules-list-count">{t('meta.taskCount', { count: tasks.length })}</span>
      </div>

      {tasks.length === 0 && !loading ? (
        <EmptyState
          icon={activeKind === 'script' ? <Terminal /> : <Bot />}
          title={activeKind === 'script' ? t('emptyScriptTitle') : t('emptyTitle')}
          description={
            activeKind === 'script' ? t('emptyScriptDescription') : t('emptyDescription')
          }
          className="border-0 bg-transparent px-4 py-10"
          action={
            !creating && hasProjects ? (
              <Button type="button" variant="outline" size="sm" onClick={onStartCreating}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{newButtonLabel}</span>
              </Button>
            ) : null
          }
        />
      ) : (
        <ul className="schedules-task-list">
          {tasks.map((task) => {
            const selected = !creating && activeTaskId === task.id;
            const failing = task.status === 'active' && task.consecutiveFailures > 0;
            const dotClass =
              task.status !== 'active'
                ? 'schedules-health-dot schedules-health-dot-paused'
                : failing
                  ? 'schedules-health-dot schedules-health-dot-fail'
                  : 'schedules-health-dot schedules-health-dot-ok';
            const fullSummary = formatScheduleSummary(task, (key) =>
              translateDynamic('schedules', key),
            );
            const compactCadence = formatCompactCadence(task, (key) =>
              translateDynamic('schedules', key),
            );
            const nextRunLabel = task.nextRunAt
              ? formatRelativeCountdown(task.nextRunAt, locale)
              : t('meta.noNextRun');

            return (
              <li key={task.id} className="schedules-task-item">
                <button
                  type="button"
                  className={
                    selected ? 'schedules-task-row schedules-task-row-active' : 'schedules-task-row'
                  }
                  onClick={() => onSelectTask(task.id)}
                >
                  <div className="schedules-task-row-top">
                    <span className="schedules-task-name-wrap">
                      <span className={dotClass} aria-hidden="true" />
                      <span className="schedules-task-name">{task.title}</span>
                    </span>
                    <Badge
                      variant={failing ? 'destructive' : statusBadgeVariant(task.status)}
                      className="shrink-0"
                    >
                      {failing ? t('meta.lastFailed') : t(`status.${task.status}`)}
                    </Badge>
                  </div>
                  <div className="schedules-task-row-meta schedules-task-row-meta-compact">
                    <AppTooltip content={fullSummary}>
                      <span className="schedules-task-project">
                        {compactCadence} · {projectNames.get(task.projectId) ?? task.projectId}
                      </span>
                    </AppTooltip>
                    <AppTooltip
                      content={task.nextRunAt ? formatDateTime(task.nextRunAt) : undefined}
                    >
                      <span className="schedules-task-next">{nextRunLabel}</span>
                    </AppTooltip>
                  </div>
                </button>
                <AppTooltip content={t('actions.runNow')}>
                  <button
                    type="button"
                    className="schedules-quick-run"
                    aria-label={`${t('actions.runNow')}: ${task.title}`}
                    disabled={runNowPending}
                    onClick={(event) => {
                      event.stopPropagation();
                      onQuickRun(task.id);
                    }}
                  >
                    <Play className="size-3" aria-hidden="true" />
                  </button>
                </AppTooltip>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
