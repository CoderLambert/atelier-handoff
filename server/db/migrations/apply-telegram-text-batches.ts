/**
 * @file 执行 Telegram 文本批次的数据库迁移。
 * @implementation 从固定发行资源读取 v21 SQL，由 Store 在事务中执行。
 * @updated 2026-11-30T03:23:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyTelegramTextBatches(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0021-telegram-text-batches.sql', import.meta.url), 'utf8'));
}
