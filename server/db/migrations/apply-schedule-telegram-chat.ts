/**
 * @file 执行 v27 定时任务目标 Telegram Chat 迁移。
 * @implementation 从固定发行资源读取 v27 SQL，由 Store 在事务中执行。
 * @updated 2026-12-02T08:15:00-06:00
 */
import { readFileSync } from 'node:fs';

export function applyScheduleTelegramChat(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0027-schedule-telegram-chat.sql', import.meta.url), 'utf8'));
}
