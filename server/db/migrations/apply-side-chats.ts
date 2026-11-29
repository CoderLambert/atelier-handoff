/**
 * @file 执行持久侧聊的数据库迁移。
 * @implementation 从固定发行资源读取 v19 SQL，由 Store 在事务中执行。
 * @updated 2026-11-29T23:56:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applySideChats(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0019-side-chats.sql', import.meta.url), 'utf8'));
}
