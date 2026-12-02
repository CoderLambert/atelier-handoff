/**
 * @file 维护定时任务定向 Telegram 告警投递队列。
 * @implementation 按任务指定的 notifyTelegramChatId（未指定时回退到首个已绑定 Telegram Chat）生成告警载荷，供桌面端 Telegram 适配器轮询投递并确认。
 * @updated 2026-12-02T08:15:00-06:00
 */
import { randomUUID } from 'node:crypto';
import type { TelegramScheduleAlert } from '../../../shared/schedules.js';
import type { Store } from '../../store.js';
import type { ScheduleTelegramNotification } from './scheduler.js';

const MAX_PENDING_ALERTS = 100;

export function createScheduleTelegramAlertQueue(store: Pick<Store, 'channels'>) {
  const pending = new Map<string, TelegramScheduleAlert>();

  function enqueue(notification: ScheduleTelegramNotification): TelegramScheduleAlert | null {
    const { task, run, summary } = notification;
    const bindings = store.channels.listBindings('telegram');
    if (bindings.length === 0) return null;

    const targetBinding = task.notifyTelegramChatId
      ? bindings.find((item) => item.chatId === task.notifyTelegramChatId)
      : bindings[0];
    if (!targetBinding) return null;

    const statusIcon = run.status === 'completed' ? '✅' : '❌';
    const kindLabel = task.executorKind === 'script' ? '脚本任务' : 'AI 任务';
    const header = `${statusIcon} [${kindLabel}] ${task.title}`;
    const text = `${header}\n\n${summary}`.slice(0, 3800);

    const alert: TelegramScheduleAlert = {
      id: randomUUID(),
      chatId: targetBinding.chatId,
      taskId: task.id,
      taskTitle: task.title,
      executorKind: task.executorKind,
      status: run.status,
      text,
      createdAt: new Date().toISOString(),
    };
    if (pending.size >= MAX_PENDING_ALERTS) {
      const oldestKey = pending.keys().next().value;
      if (oldestKey) pending.delete(oldestKey);
    }
    pending.set(alert.id, alert);
    return alert;
  }

  function list(limit = 20): TelegramScheduleAlert[] {
    return Array.from(pending.values()).slice(0, Math.max(1, Math.min(limit, 50)));
  }

  function ack(id: string): boolean {
    return pending.delete(id);
  }

  return { enqueue, list, ack };
}

export type ScheduleTelegramAlertQueue = ReturnType<typeof createScheduleTelegramAlertQueue>;
