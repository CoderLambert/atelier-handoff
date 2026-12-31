/**
 * @file 执行项目学习状态的 SQLite v37 迁移。
 * @implementation 仅加载发行清单内的固定 SQL，沿用 Store 启动事务和版本复核。
 * @updated 2027-01-01T01:45:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyMemoryLearning(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0037-memory-learning.sql', import.meta.url), 'utf8'));
}
