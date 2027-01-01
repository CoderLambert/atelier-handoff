/**
 * @file 按项目读取并更新任务经验状态。
 * @implementation 将任务经验表和对应共享契约绑定至项目快照仓储，损坏状态统一返回无原文错误。
 * @updated 2027-01-01T01:55:00+08:00
 */
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { emptyExperienceState, experienceStateSchema } from '#shared/memory/experience.js';
import { memoryExperience } from '../schema/memory-experience.js';
import { projectMemoryState } from './project-memory-state.js';

export function createMemoryExperienceRepository(db: BetterSQLite3Database) {
  return projectMemoryState(
    db,
    memoryExperience,
    experienceStateSchema,
    emptyExperienceState,
    'Invalid stored memory experience state.',
  );
}
