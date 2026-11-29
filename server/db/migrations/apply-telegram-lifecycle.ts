/**
 * @file 执行 Telegram 消息生命周期的数据库迁移。
 * @implementation 从固定发行资源读取 v20 SQL，由 Store 在事务中执行。
 * @updated 2026-11-30T12:00:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyTelegramLifecycle(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0020-telegram-lifecycle.sql', import.meta.url), 'utf8'));
}
