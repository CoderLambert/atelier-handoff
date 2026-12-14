/**
 * @file 定时任务表单的调度时间状态与纯辅助函数。
 * @implementation 统一封装时区默认值、本地时间格式化、星期切换以及 ScheduleTiming 构造，供 AI 与脚本表单复用。
 * @updated 2026-12-04T08:00:00Z
 */
import { assertNever } from '@shared/errors';
import type { ScheduledTask, ScheduleTiming } from '@shared/types';

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export interface TimingFieldsState {
  timingKind: ScheduleTiming['kind'];
  time: string;
  everyDays: number;
  weekdays: number[];
  everyMinutes: number;
  runAtLocal: string;
  cronExpression: string;
  timeZone: string;
}

export function defaultTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function createInitialTimingState(
  task: ScheduledTask | undefined,
  defaults: {
    kind: ScheduleTiming['kind'];
    everyMinutes: number;
    cronExpression: string;
  },
): TimingFieldsState {
  return {
    timingKind: task?.timing.kind ?? defaults.kind,
    time:
      task?.timing.kind === 'daily' || task?.timing.kind === 'weekly' ? task.timing.time : '09:00',
    everyDays: task?.timing.kind === 'daily' ? task.timing.everyDays : 1,
    weekdays: task?.timing.kind === 'weekly' ? [...task.timing.weekdays] : [1, 2, 3, 4, 5],
    everyMinutes:
      task?.timing.kind === 'interval'
        ? Math.max(1, Math.round(task.timing.everySeconds / 60))
        : defaults.everyMinutes,
    runAtLocal:
      task?.timing.kind === 'once'
        ? toLocalDateTimeInput(task.timing.runAt)
        : toLocalDateTimeInput(new Date(Date.now() + 3_600_000).toISOString()),
    cronExpression: task?.timing.kind === 'cron' ? task.timing.expression : defaults.cronExpression,
    timeZone: task?.timeZone ?? defaultTimeZone(),
  };
}

export function applyScheduleTimingToState(
  prev: TimingFieldsState,
  timing: ScheduleTiming,
  timeZone?: string,
): TimingFieldsState {
  const next: TimingFieldsState = {
    ...prev,
    timingKind: timing.kind,
    ...(timeZone !== undefined ? { timeZone } : {}),
  };
  if (timing.kind === 'daily') {
    next.time = timing.time;
    next.everyDays = timing.everyDays;
  } else if (timing.kind === 'weekly') {
    next.time = timing.time;
    next.weekdays = [...timing.weekdays];
  } else if (timing.kind === 'interval') {
    next.everyMinutes = Math.max(1, Math.round(timing.everySeconds / 60));
  } else if (timing.kind === 'once') {
    next.runAtLocal = toLocalDateTimeInput(timing.runAt);
  } else if (timing.kind === 'cron') {
    next.cronExpression = timing.expression;
  }
  return next;
}

export function buildScheduleTiming(state: TimingFieldsState): ScheduleTiming {
  switch (state.timingKind) {
    case 'manual':
      return { kind: 'manual' };
    case 'once':
      return { kind: 'once', runAt: new Date(state.runAtLocal).toISOString() };
    case 'interval':
      return { kind: 'interval', everySeconds: Math.max(1, state.everyMinutes) * 60 };
    case 'daily':
      return { kind: 'daily', time: state.time, everyDays: Math.max(1, state.everyDays) };
    case 'weekly':
      return {
        kind: 'weekly',
        time: state.time,
        weekdays: state.weekdays.length > 0 ? [...state.weekdays].sort((a, b) => a - b) : [1],
      };
    case 'cron':
      return { kind: 'cron', expression: state.cronExpression.trim() };
    default:
      return assertNever(state.timingKind);
  }
}

export function toggleWeekdayValue(weekdays: readonly number[], day: number): number[] {
  return weekdays.includes(day)
    ? weekdays.length > 1
      ? weekdays.filter((item) => item !== day)
      : [...weekdays]
    : [...weekdays, day].sort((a, b) => a - b);
}
