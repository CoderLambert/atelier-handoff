/**
 * @file 执行 v32 并行分支编排波次与任务卡表迁移。
 * @implementation 从固定发行资源读取 v32 SQL，由 Store 在事务中幂等执行。
 * @updated 2026-12-23T01:10:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyBranchOrchestration(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0032-branch-orchestration.sql', import.meta.url), 'utf8'));
}
