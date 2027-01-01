/**
 * @file 执行项目任务经验及工具顺序索引的 SQLite v38 迁移。
 * @implementation 仅从发行资源加载固定 SQL，由 Store 统一管理事务和版本检查。
 * @updated 2027-01-01T01:55:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyMemoryExperience(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0038-memory-experience.sql', import.meta.url), 'utf8'));
}
