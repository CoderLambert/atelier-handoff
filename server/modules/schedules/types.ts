/**
 * @file 定义定时任务调度器的配置、触发参数、派发上下文与常量契约。
 * @implementation 隔离调度器对外接口类型与时间/并发阈值常量，供调度主循环与脚本/Agent 派发器共享。
 * @updated 2026-12-04T15:00:00+08:00
 */
import type { ScheduledTask, ScheduledTaskRun } from '../../../shared/schedules.js';
import type { Session } from '../../../shared/types.js';
import type { Store } from '../../store.js';
import type { ConsumerScopeStore } from '../runs/consumer-scope.js';
import type { StartRun } from '../runs/create-run.js';

export const MISFIRE_THRESHOLD_MS = 60_000;
export const DRIFT_FALLBACK_MS = 60_000;
export const MAX_TIMER_DELAY_MS = 2_147_483_647;
// Reserve 1 of the 3 global execution slots for interactive user sessions.
export const SCHEDULE_CONCURRENCY_CAP = 2;

export type SchedulerStore = ConsumerScopeStore &
  Pick<Store, 'list' | 'transaction' | 'event' | 'events'>;

export interface TriggerScheduleOptions {
  triggerKind: 'manual' | 'agent' | 'webhook' | 'script';
  projectId?: string;
  input?: string;
  idempotencyKey?: string;
  triggerSource?: string;
  allowPaused?: boolean;
  chainDepth?: number;
  visitedTaskIds?: readonly string[];
}

export interface TriggerScheduleResult {
  run: ScheduledTaskRun;
  deduplicated: boolean;
}

export interface ScheduleTelegramNotification {
  task: ScheduledTask;
  run: ScheduledTaskRun;
  summary: string;
}

export interface DispatchTaskMeta {
  input?: string;
  idempotencyKey?: string;
  triggerSource?: string;
  chainDepth?: number;
  visitedTaskIds?: readonly string[];
}

export interface ScheduleSchedulerOptions {
  store: SchedulerStore;
  createSession(input: {
    projectId: string;
    agentRevisionId?: string;
    title?: string;
    origin?: 'schedule';
  }): Promise<Session>;
  createRun: StartRun;
  sameSessionRunning(sessionId: string): boolean;
  isShuttingDown(): boolean;
  onTelegramNotify?: (notification: ScheduleTelegramNotification) => Promise<void> | void;
  clock?: () => Date;
  maxTimerMs?: number;
}
