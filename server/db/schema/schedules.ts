/**
 * @file 定义定时任务与触发历史的 Drizzle 表结构。
 * @implementation 使用外键级联管理项目归属与会话解绑，并维护 AI/脚本双执行器、回调配置、退出码与输出快照字段。
 * @updated 2026-12-02T08:15:00-06:00
 */
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects, runs, sessions } from './session-snapshot.js';

export const scheduledTasks = sqliteTable('scheduled_tasks', {
  id: text('id').primaryKey().notNull(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  executorKind: text('executor_kind').notNull().default('agent'),
  slug: text('slug'),
  targetMode: text('target_mode').notNull(),
  targetSessionId: text('target_session_id').references(() => sessions.id, {
    onDelete: 'set null',
  }),
  agentRevisionId: text('agent_revision_id'),
  model: text('model'),
  effort: text('effort'),
  title: text('title').notNull(),
  prompt: text('prompt').notNull(),
  scriptCwd: text('script_cwd'),
  scriptEnvPolicy: text('script_env_policy').notNull().default('host_inherit'),
  callbackCondition: text('callback_condition'),
  callbackTaskId: text('callback_task_id'),
  notifyTelegram: integer('notify_telegram').notNull().default(0),
  notifyTelegramChatId: text('notify_telegram_chat_id'),
  timingKind: text('timing_kind').notNull(),
  timingJson: text('timing_json').notNull(),
  timeZone: text('time_zone').notNull(),
  mode: text('mode').notNull(),
  executionPreference: text('execution_preference').notNull().default('project-v1'),
  approvalMode: text('approval_mode'),
  maxSearchChargeFen: integer('max_search_charge_fen').notNull().default(0),
  timeoutMs: integer('timeout_ms'),
  misfirePolicy: text('misfire_policy').notNull().default('run_once'),
  overlapPolicy: text('overlap_policy').notNull().default('skip'),
  notifyPolicy: text('notify_policy').notNull().default('on_error'),
  remoteTriggerEnabled: integer('remote_trigger_enabled').notNull().default(0),
  triggerTokenHash: text('trigger_token_hash'),
  status: text('status').notNull().default('active'),
  pauseReason: text('pause_reason'),
  nextRunAt: text('next_run_at'),
  lastRunAt: text('last_run_at'),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  createdBy: text('created_by').notNull(),
  createdSessionId: text('created_session_id'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const scheduledTaskRuns = sqliteTable('scheduled_task_runs', {
  id: text('id').primaryKey().notNull(),
  taskId: text('task_id')
    .notNull()
    .references(() => scheduledTasks.id, { onDelete: 'cascade' }),
  triggerKind: text('trigger_kind').notNull(),
  scheduledFor: text('scheduled_for').notNull(),
  targetSessionId: text('target_session_id'),
  runId: text('run_id').references(() => runs.id, { onDelete: 'set null' }),
  promptSnapshot: text('prompt_snapshot').notNull(),
  status: text('status').notNull(),
  skipReason: text('skip_reason'),
  error: text('error'),
  exitCode: integer('exit_code'),
  durationMs: integer('duration_ms'),
  stdout: text('stdout'),
  stderr: text('stderr'),
  outputTruncated: integer('output_truncated').notNull().default(0),
  outputHash: text('output_hash'),
  outputChanged: integer('output_changed'),
  idempotencyKey: text('idempotency_key'),
  triggerSource: text('trigger_source'),
  chainDepth: integer('chain_depth').notNull().default(0),
  createdAt: text('created_at').notNull(),
  finishedAt: text('finished_at'),
});
