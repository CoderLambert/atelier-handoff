/**
 * @file 定义 AST 规则本地个人偏好表的 Drizzle 表结构。
 * @implementation 与 v34 SQLite STRICT 迁移保持逐列一致，按 (project_id, rule_id) 联合主键隔离项目级偏好。
 * @updated 2026-12-27T11:09:00-08:00
 */
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const astRulePreferences = sqliteTable(
  'ast_rule_preferences',
  {
    projectId: text('project_id').notNull(),
    ruleId: text('rule_id').notNull(),
    enabled: integer('enabled').notNull().default(1),
    localNote: text('local_note').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.ruleId] })],
);
