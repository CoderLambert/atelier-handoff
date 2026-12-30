/**
 * @file 渲染定时任务详情页顶部的四格核心状态摘要条。
 * @implementation 展示触发周期、下次执行倒计时、最近一次运行结果（退出码/耗时）与通知策略摘要。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { ScheduledTaskRun, ScheduledTask } from '@shared/types';
import { translateDynamic, useUiTranslation } from '@/i18n';
import { formatScheduleSummary } from './card';
import { formatCompactCadence, formatRelativeCountdown } from './schedule-helpers';
import { AppTooltip } from '@components/ui/tooltip';

export interface ScheduleMetaStripProps {
  task: ScheduledTask;
  latestRun?: ScheduledTaskRun;
  formatDateTime: (iso: string) => string;
  formatNotifySummary: (task: ScheduledTask) => string;
}

export function ScheduleMetaStrip({
  task,
  latestRun,
  formatDateTime,
  formatNotifySummary,
}: ScheduleMetaStripProps) {
  const { t, locale } = useUiTranslation('schedules');

  return (
    <div className="schedules-meta-strip">
      <div className="schedules-meta-cell">
        <span className="schedules-meta-cell-label">{t('meta.cadenceLabel')}</span>
        <AppTooltip
          content={formatScheduleSummary(task, (key) => translateDynamic('schedules', key))}
        >
          <span className="schedules-meta-cell-value">
            {formatCompactCadence(task, (key) => translateDynamic('schedules', key))} ·{' '}
            {task.timeZone}
          </span>
        </AppTooltip>
      </div>
      <div className="schedules-meta-cell">
        <span className="schedules-meta-cell-label">{t('meta.nextRunLabel')}</span>
        <AppTooltip content={task.nextRunAt ? formatDateTime(task.nextRunAt) : undefined}>
          <span className="schedules-meta-cell-value">
            {task.nextRunAt
              ? `${formatRelativeCountdown(task.nextRunAt, locale)} (${formatDateTime(task.nextRunAt)})`
              : t('meta.noNextRun')}
          </span>
        </AppTooltip>
      </div>
      <div className="schedules-meta-cell">
        <span className="schedules-meta-cell-label">{t('meta.lastResultLabel')}</span>
        <span
          className={
            latestRun?.status === 'failed'
              ? 'schedules-meta-cell-value schedules-meta-cell-err'
              : latestRun?.status === 'completed'
                ? 'schedules-meta-cell-value schedules-meta-cell-ok'
                : 'schedules-meta-cell-value'
          }
        >
          {!latestRun
            ? t('meta.neverRan')
            : `${latestRun.status === 'failed' ? '✗' : '✓'} ${
                latestRun.exitCode !== null
                  ? `${t('history.exitCode', { code: latestRun.exitCode })} · `
                  : ''
              }${
                latestRun.durationMs !== null
                  ? latestRun.durationMs < 1000
                    ? `${latestRun.durationMs}ms`
                    : `${(latestRun.durationMs / 1000).toFixed(1)}s`
                  : t(`runStatus.${latestRun.status}`)
              }`}
        </span>
      </div>
      <div className="schedules-meta-cell">
        <span className="schedules-meta-cell-label">{t('meta.notifyLabel')}</span>
        <span className="schedules-meta-cell-value">{formatNotifySummary(task)}</span>
      </div>
    </div>
  );
}
