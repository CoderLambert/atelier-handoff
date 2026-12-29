/**
 * @file 提供定时任务状态徽章样式、紧凑周期摘要与相对倒计时格式化辅助函数。
 * @implementation 纯函数集合，供定时任务列表侧栏与详情摘要条共享，无副作用与循环依赖。
 * @updated 2026-12-29T02:55:00-08:00
 */
import type { ScheduledTask } from '@shared/types';
import { assertNever } from '@shared/errors';

export function statusBadgeVariant(status: ScheduledTask['status']) {
  if (status === 'active') return 'default' as const;
  if (status === 'paused') return 'secondary' as const;
  return 'outline' as const;
}

export function formatCompactCadence(
  task: Pick<ScheduledTask, 'timing'>,
  t: (key: string) => string,
): string {
  const { timing } = task;
  switch (timing.kind) {
    case 'manual':
      return t('timing.manual');
    case 'daily':
      return `${t('timing.daily')} ${timing.time}`;
    case 'weekly': {
      const days = timing.weekdays.map((day) => t(`weekday.${day}`)).join(' / ');
      return `${t('timing.weekly')} ${days} ${timing.time}`;
    }
    case 'interval':
      return `${t('timing.interval')} ${Math.round(timing.everySeconds / 60)}m`;
    case 'once':
      return t('timing.once');
    case 'cron':
      return timing.expression;
    default:
      return assertNever(timing);
  }
}

export function formatRelativeCountdown(iso: string, locale: string): string {
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86400), 'day');
}
