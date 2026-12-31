/**
 * @file 映射单项目学习状态的 SQLite v37 表。
 * @implementation 以项目外键作为主键，项目删除时一并清除版本、证据和额度快照。
 * @updated 2027-01-01T01:45:00+08:00
 */
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects } from './session-snapshot.js';

export const memoryLearning = sqliteTable('memory_learning', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  stateJson: text('state_json').notNull(),
});
