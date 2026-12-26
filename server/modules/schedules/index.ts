/**
 * @file 装配定时任务领域服务与调度器。
 * @implementation 统一创建 ScheduleService 与 ScheduleScheduler，并通过 mcpHost 桥接服务与延迟挂载的触发器，支持 Telegram 告警通知回调，避免循环依赖。
 * @updated 2026-12-26T12:20:00-06:00
 */
import { AppError } from '#shared/errors.js';
import type { Session } from '#shared/types.js';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import type { Store } from '#server/store.js';
import type { ConsumerScopeStore } from '#server/modules/runs/index.js';
import type { StartRun } from '#server/modules/runs/index.js';
import { createScheduleDeletionParticipant } from './deletion-participant.js';
import {
  createScheduleScheduler,
  type ScheduleTelegramNotification,
  type TriggerScheduleOptions,
} from './scheduler.js';
import { createScheduleService } from './service.js';
import { createScheduleTelegramAlertQueue } from './telegram-alerts.js';

export function createSchedulesRuntime(options: {
  store: ConsumerScopeStore & Pick<Store, 'list' | 'transaction' | 'event' | 'events' | 'channels'>;
  agents: Pick<AgentProfiles, 'requireReady'>;
  nativeExecution?: boolean;
  sameSessionRunning(sessionId: string): boolean;
  isShuttingDown(): boolean;
}) {
  let rescheduleTasks: (() => void) | undefined;
  const service = createScheduleService({
    store: options.store,
    agents: options.agents,
    nativeExecution: options.nativeExecution,
    onChanged: () => rescheduleTasks?.(),
  });
  const telegramAlerts = createScheduleTelegramAlertQueue(options.store);
  let scheduler: ReturnType<typeof createScheduleScheduler> | undefined;

  const mcpHost = {
    list: service.list,
    get: service.get,
    resolve: service.resolve,
    getRun: service.getRun,
    create: service.create,
    update: service.update,
    remove: service.remove,
    trigger: (idOrSlug: string, triggerOptions: TriggerScheduleOptions) => {
      if (!scheduler) {
        throw new AppError('SCHEDULE_NOT_READY', '定时任务调度器尚未就绪。', 503);
      }
      return scheduler.trigger(idOrSlug, triggerOptions);
    },
  };

  function attach(deps: {
    createSession(input: {
      projectId: string;
      agentRevisionId?: string;
      title?: string;
      origin?: 'schedule';
    }): Promise<Session>;
    createRun: StartRun;
    onTelegramNotify?: (notification: ScheduleTelegramNotification) => Promise<void> | void;
  }) {
    scheduler = createScheduleScheduler({
      store: options.store,
      createSession: deps.createSession,
      createRun: deps.createRun,
      sameSessionRunning: options.sameSessionRunning,
      isShuttingDown: options.isShuttingDown,
      onTelegramNotify:
        deps.onTelegramNotify ??
        ((n) => {
          telegramAlerts.enqueue(n);
        }),
    });
    rescheduleTasks = scheduler.reschedule;
    scheduler.start();
    return scheduler;
  }

  const deletionParticipant = createScheduleDeletionParticipant(options.store, () =>
    rescheduleTasks?.(),
  );
  return { service, mcpHost, attach, deletionParticipant, telegramAlerts };
}
export { generateScheduleScriptDraft, scriptGeneratorLimits } from './script-generator.js';
export type { ScheduleScheduler } from './scheduler.js';
export type { ScheduleService } from './service.js';
export type { ScheduleTelegramAlertQueue } from './telegram-alerts.js';
