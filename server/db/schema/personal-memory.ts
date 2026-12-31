/**
 * @file 定义个人偏好和项目开关的 Drizzle 表。
 * @implementation 映射 v36 的单行全局配置及随项目删除的独立版本开关。
 * @updated 2027-01-01T01:21:00+08:00
 */
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects } from './session-snapshot.js';

export const personalMemory = sqliteTable('personal_memory', {
  id: integer('id').primaryKey(),
  revision: integer('revision').notNull(),
  choicesJson: text('choices_json').notNull(),
});

export const personalMemoryProjects = sqliteTable('personal_memory_projects', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull(),
});
