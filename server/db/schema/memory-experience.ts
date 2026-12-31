/**
 * @file 映射 SQLite v38 按项目独立存储的经验状态。
 * @implementation 项目标识既是主键也是级联外键，同一项目仅有一个带版本的证据快照。
 * @updated 2027-01-01T01:55:00+08:00
 */
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects } from './session-snapshot.js';

export const memoryExperience = sqliteTable('memory_experience', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  stateJson: text('state_json').notNull(),
});
