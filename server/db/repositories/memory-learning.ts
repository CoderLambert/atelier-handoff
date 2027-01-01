/**
 * @file 按项目读取并更新学习状态。
 * @implementation 将学习表和对应共享契约绑定至项目快照仓储，损坏状态统一返回无原文错误。
 * @updated 2027-01-01T01:55:00+08:00
 */
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { emptyLearningState, learningStateSchema } from '#shared/memory/learning.js';
import { memoryLearning } from '../schema/memory-learning.js';
import { projectMemoryState } from './project-memory-state.js';

export function createMemoryLearningRepository(db: BetterSQLite3Database) {
  return projectMemoryState(
    db,
    memoryLearning,
    learningStateSchema,
    emptyLearningState,
    'Invalid stored memory learning state.',
  );
}
