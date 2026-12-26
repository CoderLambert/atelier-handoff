/**
 * @file 执行 v33 并行分支编排时间线表与父分支协调会话外键迁移。
 * @implementation 从固定发行资源读取 v33 SQL，由 Store 在事务中幂等执行。
 * @updated 2026-12-25T20:50:00-08:00
 */
import { readFileSync } from 'node:fs';

export function applyBranchOrchestrationV22(executeSql: (source: string) => unknown): void {
  executeSql(
    readFileSync(
      new URL('./0033-branch-orchestration-timeline-and-coordinator.sql', import.meta.url),
      'utf8',
    ),
  );
}
