/**
 * @file 执行 v26 定时脚本任务与输出日志迁移。
 * @implementation 从固定发行资源读取 v26 SQL，由 Store 在事务中执行。
 * @updated 2026-12-02T07:30:00-06:00
 */
import { readFileSync } from 'node:fs';

export function applyScheduleScriptExecutor(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0026-schedule-script-executor.sql', import.meta.url), 'utf8'));
}
