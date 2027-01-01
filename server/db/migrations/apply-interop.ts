/**
 * @file 执行原生引擎会话、委派任务与收件箱的版本迁移。
 * @implementation 事务内加载 v40 和 v41 固定迁移，保留旧会话、原生标识及唯一索引。
 * @updated 2027-01-01T16:34:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyInterop(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0040-interop.sql', import.meta.url), 'utf8'));
}

export function applyLocalEngines(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0041-local-engines.sql', import.meta.url), 'utf8'));
}
