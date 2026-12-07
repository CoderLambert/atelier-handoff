/**
 * @file 执行 v29 项目工单与阶段会话引用表迁移。
 * @implementation 从固定发行资源读取 v29 SQL，由 Store 在事务中执行并保持幂等。
 * @updated 2026-12-07T06:53:00-06:00
 */
import { readFileSync } from 'node:fs';

export function applyProjectTickets(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0029-project-tickets.sql', import.meta.url), 'utf8'));
}
