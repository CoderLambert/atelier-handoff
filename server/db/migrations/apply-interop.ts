/**
 * @file 执行原生引擎会话、委派任务与收件箱的 v40 迁移。
 * @implementation Store 事务内读取发行包固定 SQL，保留旧会话与 Claude 原生标识。
 * @updated 2027-01-01T02:18:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyInterop(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0040-interop.sql', import.meta.url), 'utf8'));
}
