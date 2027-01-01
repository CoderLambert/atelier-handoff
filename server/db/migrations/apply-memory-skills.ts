/**
 * @file 执行项目 Skill 审批账本的 SQLite v39 迁移。
 * @implementation 从发行资源读取固定 SQL，由 Store 在同一事务内迁移并复核版本。
 * @updated 2027-01-01T02:04:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyMemorySkills(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0039-memory-skills.sql', import.meta.url), 'utf8'));
}
