/**
 * @file 定义项目工单、阶段与原子会话引用的 Drizzle 表结构。
 * @implementation 与 v29 SQLite STRICT 迁移保持逐列一致，外键级联保护工单与会话一致性。
 * @updated 2026-12-07T06:54:00-06:00
 */
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects, sessions } from './session-snapshot.js';
import { gitWorktrees } from './git-worktrees.js';

export const tickets = sqliteTable('tickets', {
  id: text('id').primaryKey().notNull(),
  seq: integer('seq').notNull(),
  code: text('code').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  baseBranch: text('base_branch').notNull(),
  branch: text('branch').notNull(),
  useWorktree: integer('use_worktree').notNull(),
  worktreeId: text('worktree_id').references(() => gitWorktrees.id, { onDelete: 'set null' }),
  worktreeCleaned: integer('worktree_cleaned').notNull(),
  status: text('status').notNull(),
  attentionKind: text('attention_kind'),
  skipPlan: integer('skip_plan').notNull(),
  sortOrder: integer('sort_order').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  archivedAt: text('archived_at'),
});

export const ticketStages = sqliteTable('ticket_stages', {
  id: text('id').primaryKey().notNull(),
  ticketId: text('ticket_id')
    .notNull()
    .references(() => tickets.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  kind: text('kind').notNull(),
  label: text('label').notNull(),
  status: text('status').notNull(),
  permissionTier: text('permission_tier').notNull(),
  summary: text('summary'),
  feedback: text('feedback'),
  sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const ticketSessionRefs = sqliteTable('ticket_session_refs', {
  ticketId: text('ticket_id')
    .notNull()
    .references(() => tickets.id, { onDelete: 'cascade' }),
  stageId: text('stage_id')
    .notNull()
    .references(() => ticketStages.id, { onDelete: 'cascade' }),
  sessionId: text('session_id')
    .primaryKey()
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  worktreeId: text('worktree_id').references(() => gitWorktrees.id, { onDelete: 'set null' }),
  role: text('role').notNull(),
  createdAt: text('created_at').notNull(),
});
