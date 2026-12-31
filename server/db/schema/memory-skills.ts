/**
 * @file 映射 SQLite v39 的项目 Skill 审批账本。
 * @implementation 以项目外键标识唯一账本；删除项目仅清除审批与回退依据，不关联删除全局 Skill。
 * @updated 2027-01-01T02:04:00+08:00
 */
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects } from './session-snapshot.js';

export const memorySkills = sqliteTable('memory_skills', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  stateJson: text('state_json').notNull(),
});
