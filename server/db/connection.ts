/**
 * @file 打开工作台 SQLite 连接并装配 Drizzle 仓储。
 * @implementation 回填时按进度报告条数，收集事务内授权变化。启动迁移前备份旧库，共享数据库句柄，组合只读项目历史查询、委派和原生绑定仓储，在 v42 转录日志后追加 v43 子任务身份快照。
 * @updated 2027-01-02T02:50:00-08:00
 */
import { applyTranscriptAuthorization } from './migrations/apply-transcript-authorization.js';
import { transcriptAuthorizationRepository } from './repositories/transcript-authorization.js';
import { applyTranscriptJournal } from './migrations/apply-transcript-journal.js';
import { prepareTranscriptBackfill } from './repositories/transcript-changes-backfill.js';
import { transcriptChangesRepository } from './repositories/transcript-changes.js';
import { transcriptHistoryRepository } from './repositories/transcript-history.js';
import { backfillTranscriptHistory } from './repositories/transcript-history-backfill.js';
import { applyInterop, applyLocalEngines } from './migrations/apply-interop.js';
import { createInteropRepository } from './repositories/interop/index.js';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { backupWorkspaceDatabase } from './maintenance/workspace-backup.js';
import SQLite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { appConfigRepository } from './repositories/app-config.js';
import { documentTablesRepository } from './repositories/document-tables.js';
import { sessionSnapshotRepository } from './repositories/session-snapshot.js';
import { sessionEventRepository } from './repositories/session-events.js';
import { runReceiptRepository } from './repositories/run-receipts.js';
import {
  applyBootstrapV1,
  applyBootstrapV2,
  applyBootstrapV3,
  applyBootstrapV4,
  applyBootstrapV5,
} from './migrations/apply-bootstrap-v1-v5.js';
import { applySnapshotIndexes } from './migrations/apply-snapshot-indexes.js';
import { applySubagents } from './migrations/apply-subagents.js';
import { subagentRepository } from './repositories/subagents.js';
import { workspaceLayoutRepository } from './repositories/workspace-layout.js';
import { gitMultiCommitPreferencesRepository } from './repositories/git-multi-commit-preferences.js';
import { shortcutPreferencesRepository } from './repositories/shortcut-preferences.js';
import { quickActionPreferencesRepository } from './repositories/quick-action-preferences.js';
import { skillInheritanceRepository } from './repositories/skill-inheritance.js';
import { skillToolBindingsRepository } from './repositories/skill-tool-bindings.js';
import { githubPublicAuthRepository } from './repositories/github-public-auth.js';
import { taskPlanningRepository } from './repositories/task-planning.js';

import { applyGitWorktrees } from './migrations/apply-git-worktrees.js';
import { gitWorktreeRepository } from './repositories/git-worktrees.js';
import { messageQueueRepository } from './repositories/message-queue.js';
import { runtimeRecordRepositories } from './repositories/runtime-records.js';
import { applyRuntimeHotpathIndexes } from './migrations/apply-runtime-hotpath-indexes.js';
import { applyGitCommitOperations } from './migrations/apply-git-commit-operations.js';
import { applyGitCommitOperationLifecycle } from './migrations/apply-git-commit-operation-lifecycle.js';
import { gitCommitOperationRepository } from './repositories/git-commit-operations.js';
import { assertForeignKeyIntegrity } from './maintenance/foreign-key-integrity.js';
import { applyScheduledTasks } from './migrations/apply-scheduled-tasks.js';
import { applyScheduleTriggers } from './migrations/apply-schedule-triggers.js';
import { applyScheduleExecutionPreference } from './migrations/apply-schedule-execution-preference.js';
import { applyScheduleModelEffort } from './migrations/apply-schedule-model-effort.js';
import { scheduleRepository } from './repositories/schedules.js';
import {
  applyChannels,
  applyChannelSessionRouting,
  applyChannelExecutionMode,
} from './migrations/apply-channels.js';
import { channelRepository } from './repositories/channels.js';
import { applySideChats } from './migrations/apply-side-chats.js';
import { sideChatRepository } from './repositories/side-chats.js';
import { applyTelegramLifecycle } from './migrations/apply-telegram-lifecycle.js';
import { applyTelegramTextBatches } from './migrations/apply-telegram-text-batches.js';
import { telegramRepository } from './repositories/telegram.js';
import { applyLivePlanReviews } from './migrations/apply-live-plan-reviews.js';
import { livePlanReviewRepository } from './repositories/live-plan-reviews.js';
import { applyProjectSessionRefs } from './migrations/apply-project-session-refs.js';
import { projectSessionRefsRepository } from './repositories/project-session-refs.js';
import { applySessionDeletion } from './migrations/apply-session-deletion.js';
import { sessionDeletionRepository } from './repositories/session-deletion.js';
import { applySessionConsumerCutover } from './migrations/apply-session-consumer-cutover.js';
import { applyScheduleScriptExecutor } from './migrations/apply-schedule-script-executor.js';
import { applyScheduleTelegramChat } from './migrations/apply-schedule-telegram-chat.js';
import { applyGitWorktreeDirectoryName } from './migrations/apply-git-worktree-directory-name.js';
import { applyProjectTickets } from './migrations/apply-project-tickets.js';
import { applyWorkbenchPlugins } from './migrations/apply-workbench-plugins.js';
import { applyTrustedHostPlugins } from './migrations/apply-trusted-host-plugins.js';
import { applyBranchOrchestration } from './migrations/apply-branch-orchestration.js';
import { applyBranchOrchestrationV22 } from './migrations/apply-branch-orchestration-v22.js';
import { applyAstRulePreferences } from './migrations/apply-ast-rule-preferences.js';
import { applyGitCommitReviews } from './migrations/apply-git-commit-reviews.js';
import { applyPersonalMemory } from './migrations/apply-personal-memory.js';
import { applyMemoryLearning } from './migrations/apply-memory-learning.js';
import { applyMemoryExperience } from './migrations/apply-memory-experience.js';
import { applyMemorySkills } from './migrations/apply-memory-skills.js';
import { applySubagentIdentity } from './migrations/apply-subagent-identity.js';
import { ticketsRepository } from './repositories/tickets.js';
import { pluginsRepository } from './repositories/plugins.js';
import { branchOrchestrationRepository } from './repositories/branch-orchestration.js';
import { createAstRulePreferencesRepository } from './repositories/ast-rule-preferences.js';
import { createGitCommitReviewsRepository } from './repositories/git-commit-reviews.js';
import { createPersonalMemoryRepository } from './repositories/personal-memory.js';
import { createMemoryLearningRepository } from './repositories/memory-learning.js';
import { createMemoryExperienceRepository } from './repositories/memory-experience.js';
import { createMemorySkillsRepository } from './repositories/memory-skills.js';
import { createMemoryHistoryRepository } from './repositories/memory-history.js';

import type { LegacyDatabase } from './types.js';
export type { LegacyDatabase };

export const LATEST_SCHEMA_VERSION = 43;
export type SchemaMigration = { version: number; apply: () => void };

export async function preservePreUpgradeDatabase(directory: string) {
  const file = join(directory, 'atelier.sqlite');
  if (!existsSync(file)) return;
  const inspection = new SQLite(file, { readonly: true });
  try {
    const version = Number(inspection.pragma('user_version', { simple: true }));
    if (version === 0 || version >= LATEST_SCHEMA_VERSION) return;
  } finally {
    inspection.close();
  }
  // Never overwrite a previous recovery point, even on retry after a failed migration.
  const snapshot = await mkdtemp(join(directory, 'before-v' + LATEST_SCHEMA_VERSION + '-'));
  try {
    await backupWorkspaceDatabase(file, join(snapshot, 'atelier.sqlite'), LATEST_SCHEMA_VERSION);
  } catch (error) {
    await rm(snapshot, { recursive: true, force: true });
    throw error;
  }
}

export function openWorkbenchDatabase(path: string, onMigration?: (records: number) => void) {
  const native = new SQLite(path);
  const db: LegacyDatabase = native;
  const orm = drizzle({ client: native });
  const transcriptChanges = transcriptChangesRepository(orm);
  const authorization = transcriptAuthorizationRepository(orm);
  const readUserVersion = () => Number(native.pragma('user_version', { simple: true }) ?? 0);
  let transcriptReady = readUserVersion() >= 42;
  const migrations: readonly SchemaMigration[] = [
    { version: 1, apply: () => applyBootstrapV1(native.exec.bind(native)) },
    { version: 2, apply: () => applyBootstrapV2(native.exec.bind(native)) },
    { version: 3, apply: () => applyBootstrapV3(native.exec.bind(native)) },
    { version: 4, apply: () => applyBootstrapV4(native.exec.bind(native)) },
    { version: 5, apply: () => applyBootstrapV5(native.exec.bind(native)) },
    { version: 6, apply: () => applySnapshotIndexes(db) },
    { version: 7, apply: () => applySubagents(db) },
    { version: 8, apply: () => applyGitWorktrees(db) },
    { version: 9, apply: () => applyGitCommitOperations(db) },
    { version: 10, apply: () => applyGitCommitOperationLifecycle(db) },
    { version: 11, apply: () => applyRuntimeHotpathIndexes(db) },
    { version: 12, apply: () => applyScheduledTasks(db) },
    { version: 13, apply: () => applyScheduleTriggers(db) },
    { version: 14, apply: () => applyScheduleExecutionPreference(db) },
    { version: 15, apply: () => applyScheduleModelEffort(db) },
    { version: 16, apply: () => applyChannels(db) },
    { version: 17, apply: () => applyChannelSessionRouting(db) },
    { version: 18, apply: () => applyChannelExecutionMode(db) },
    { version: 19, apply: () => applySideChats(native.exec.bind(native)) },
    { version: 20, apply: () => applyTelegramLifecycle(native.exec.bind(native)) },
    {
      version: 21,
      apply: () => {
        const execute = native.exec.bind(native);
        // The local Plan candidate also used v20, but did not create the Telegram table.
        const columns: unknown = native.pragma('table_info(telegram_updates)');
        if (!Array.isArray(columns)) throw new Error('Could not inspect Telegram receipt schema.');
        if (columns.length === 0) applyTelegramLifecycle(execute);
        applyTelegramTextBatches(execute);
      },
    },
    { version: 22, apply: () => applyLivePlanReviews(native.exec.bind(native)) },
    { version: 23, apply: () => applyProjectSessionRefs(native.exec.bind(native)) },
    { version: 24, apply: () => applySessionDeletion(native.exec.bind(native)) },
    { version: 25, apply: () => applySessionConsumerCutover(db) },
    {
      version: 26,
      apply: () => {
        const execute = native.exec.bind(native);
        const taskCols = native.pragma('table_info(scheduled_tasks)') as Array<{ name?: string }>;
        const runCols = native.pragma('table_info(scheduled_task_runs)') as Array<{
          name?: string;
        }>;
        if (
          taskCols.some((c) => c.name === 'executor_kind') &&
          runCols.some((c) => c.name === 'exit_code')
        ) {
          native.pragma('user_version = 26');
          return;
        }
        applyScheduleScriptExecutor(execute);
      },
    },
    {
      version: 27,
      apply: () => {
        const execute = native.exec.bind(native);
        const taskCols = native.pragma('table_info(scheduled_tasks)') as Array<{ name?: string }>;
        if (taskCols.some((c) => c.name === 'notify_telegram_chat_id')) {
          native.pragma('user_version = 27');
          return;
        }
        applyScheduleTelegramChat(execute);
      },
    },
    {
      version: 28,
      apply: () => {
        const execute = native.exec.bind(native);
        const cols = native.pragma('table_info(git_worktrees)') as Array<{ name?: string }>;
        if (cols.some((c) => c.name === 'directory_name')) {
          native.pragma('user_version = 28');
          return;
        }
        applyGitWorktreeDirectoryName(execute);
      },
    },
    {
      version: 29,
      apply: () => {
        applyProjectTickets(native.exec.bind(native));
      },
    },
    {
      version: 30,
      apply: () => {
        applyWorkbenchPlugins(native.exec.bind(native));
      },
    },
    {
      version: 31,
      apply: () => {
        const execute = native.exec.bind(native);
        const cols = native.pragma('table_info(installed_plugins)') as Array<{ name?: string }>;
        const existing = new Set(cols.map((c) => c.name));
        if (
          existing.has('package_digest') &&
          existing.has('trust_level') &&
          existing.has('trusted_approved_at') &&
          existing.has('trusted_approved_digest')
        ) {
          native.pragma('user_version = 31');
          return;
        }
        applyTrustedHostPlugins(execute);
      },
    },
    {
      version: 32,
      apply: () => {
        applyBranchOrchestration(native.exec.bind(native));
      },
    },
    {
      version: 33,
      apply: () => {
        const execute = native.exec.bind(native);
        const cols = native.pragma('table_info(branch_orchestration_waves)') as Array<{
          name?: string;
        }>;
        const eventCols = native.pragma('table_info(branch_orchestration_events)') as Array<{
          name?: string;
        }>;
        if (cols.some((c) => c.name === 'coordinator_session_id') && eventCols.length > 0) {
          native.pragma('user_version = 33');
          return;
        }
        applyBranchOrchestrationV22(execute);
      },
    },
    {
      version: 34,
      apply: () => {
        applyAstRulePreferences(native.exec.bind(native));
      },
    },
    {
      version: 35,
      apply: () => {
        applyGitCommitReviews(native.exec.bind(native));
      },
    },
    { version: 36, apply: () => applyPersonalMemory(native.exec.bind(native)) },
    { version: 37, apply: () => applyMemoryLearning(native.exec.bind(native)) },
    { version: 38, apply: () => applyMemoryExperience(native.exec.bind(native)) },
    { version: 39, apply: () => applyMemorySkills(native.exec.bind(native)) },
    { version: 40, apply: () => applyInterop(native.exec.bind(native)) },
    { version: 41, apply: () => applyLocalEngines(native.exec.bind(native)) },
    {
      version: 42,
      apply: () => {
        applyTranscriptJournal(native.exec.bind(native));
        const baseline = prepareTranscriptBackfill(orm, transcriptChanges.markUnavailable);
        applyTranscriptAuthorization(native.exec.bind(native));
        let records = 0;
        let last = performance.now();
        backfillTranscriptHistory(
          orm,
          (source) => {
            baseline.install(source);
            records++;
            if (onMigration && records % 128 === 0 && performance.now() - last >= 2000) {
              last = performance.now();
              onMigration(records);
            }
          },
          baseline.invalidate,
        );
        baseline.finish();
        transcriptReady = true;
      },
    },
    { version: 43, apply: () => applySubagentIdentity(db) },
  ];
  const repos = {
    interop: createInteropRepository(orm),
    transcriptChanges,
    transcriptHistory: transcriptHistoryRepository(orm),
    appConfig: appConfigRepository(orm),
    documents: documentTablesRepository(orm),
    sessionSnapshots: sessionSnapshotRepository(orm),
    sessionEvents: sessionEventRepository(orm),
    runReceipts: runReceiptRepository(orm),
    subagents: subagentRepository(orm),
    messageQueue: messageQueueRepository(orm),
    ...runtimeRecordRepositories(orm),
    workspaceLayout: workspaceLayoutRepository(orm),
    gitMultiCommitPreferences: gitMultiCommitPreferencesRepository(orm),
    shortcutPreferences: shortcutPreferencesRepository(orm),
    quickActionPreferences: quickActionPreferencesRepository(orm),
    skillInheritance: skillInheritanceRepository(orm),
    skillToolBindings: skillToolBindingsRepository(orm),
    taskPlanning: taskPlanningRepository(orm),
    githubPublicAuth: githubPublicAuthRepository(orm),
    gitWorktrees: gitWorktreeRepository(orm),
    gitCommitOperations: gitCommitOperationRepository(orm),
    schedules: scheduleRepository(orm),
    channels: channelRepository(orm),
    sideChats: sideChatRepository(orm),
    telegram: telegramRepository(orm),
    livePlanReviews: livePlanReviewRepository(orm),
    projectSessionRefs: projectSessionRefsRepository(orm),
    sessionDeletion: sessionDeletionRepository(orm),
    tickets: ticketsRepository(orm),
    plugins: pluginsRepository(orm),
    branchOrchestration: branchOrchestrationRepository(orm),
    astRulePreferences: createAstRulePreferencesRepository(orm),
    gitCommitReviews: createGitCommitReviewsRepository(orm),
    personalMemory: createPersonalMemoryRepository(orm),
    memoryLearning: createMemoryLearningRepository(orm),
    memoryExperience: createMemoryExperienceRepository(orm),
    memorySkills: createMemorySkillsRepository(orm),
    memoryHistory: createMemoryHistoryRepository(orm),
  };
  return {
    db,
    configurePragmas: () => {
      native.pragma('journal_mode = WAL');
      if (process.env.ATELIER_TEST_FAST_SQLITE === '1') {
        native.pragma('synchronous = OFF');
      }
      native.pragma('busy_timeout = 5000');
      native.pragma('foreign_keys = ON');
    },
    readUserVersion,
    flushTranscriptChanges: () =>
      transcriptReady
        ? { changed: transcriptChanges.flush(), revoked: authorization.drain() }
        : { changed: [], revoked: [] },
    readTransaction: <T>(work: () => T): T => native.transaction(work).deferred(),
    writeTransaction: <T>(work: () => T): T => native.transaction(work).immediate(),
    assertForeignKeyIntegrity: () => assertForeignKeyIntegrity(db),
    repos,
    migrations,
  };
}

export type WorkbenchRepositories = ReturnType<typeof openWorkbenchDatabase>['repos'];
