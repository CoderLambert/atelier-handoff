/**
 * @file 定义 Git 提交审阅持久化表（文件已审状态与预留审阅评论）的 Drizzle 表结构。
 * @implementation 与 v35 SQLite STRICT 迁移保持逐列一致，按 (project_id, commit_oid, file_path) 隔离项目级提交审阅状态。
 * @updated 2026-12-29T03:42:00-08:00
 */
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const gitCommitFileReviews = sqliteTable(
  'git_commit_file_reviews',
  {
    projectId: text('project_id').notNull(),
    commitOid: text('commit_oid').notNull(),
    filePath: text('file_path').notNull(),
    viewed: integer('viewed').notNull().default(1),
    note: text('note').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.commitOid, table.filePath] })],
);

export const gitCommitReviewComments = sqliteTable('git_commit_review_comments', {
  id: text('id').primaryKey().notNull(),
  projectId: text('project_id').notNull(),
  commitOid: text('commit_oid').notNull(),
  filePath: text('file_path').notNull().default(''),
  lineSide: text('line_side'),
  lineNumber: integer('line_number'),
  body: text('body').notNull(),
  status: text('status').notNull().default('open'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
