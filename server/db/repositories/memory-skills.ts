/**
 * @file 按项目读取和更新 Skill 审批账本。
 * @implementation 使用项目快照版本条件写入，在调用方的 Store 事务内与全局 Skill 变更一同提交或回滚。
 * @updated 2027-01-01T02:04:00+08:00
 */
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { emptySkillLedger, skillLedgerSchema } from '#shared/memory/skill-evolution.js';
import { memorySkills } from '../schema/memory-skills.js';
import { projectMemoryState } from './project-memory-state.js';

export function createMemorySkillsRepository(db: BetterSQLite3Database) {
  return projectMemoryState(
    db,
    memorySkills,
    skillLedgerSchema,
    emptySkillLedger,
    'Invalid stored memory skills state.',
  );
}
