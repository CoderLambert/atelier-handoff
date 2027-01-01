/**
 * @file 定义发行打包阶段对 npm package.json 清单的运行时校验与发行元数据。
 * @implementation 收口清单字段、依赖映射、Node imports 条件目标与跨平台运行时迁移清单（含 v42 会话转录日志与 v43 子任务身份快照），供 Linux 打包与平台候选包复用；未知字段保留但不参与发行决策。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { z } from 'zod';

export const packageName = z.string().regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/);

const dependencyMap = z.record(packageName, z.string().min(1));

// Node package.json "imports" targets are either a bare relative path string
// or a conditional object such as { node, default }; conditions may nest, so
// the target type and schema are recursive.
export type ImportsTarget = string | { [condition: string]: ImportsTarget };

export const importsTarget: z.ZodType<ImportsTarget> = z.lazy(() =>
  z.union([z.string(), z.record(z.string(), importsTarget)]),
);

export const manifestSchema = z.looseObject({
  name: packageName,
  version: z.string().min(1),
  license: z
    .union([z.string(), z.object({ type: z.string(), url: z.string().optional() })])
    .optional(),
  dependencies: dependencyMap.optional(),
  devDependencies: dependencyMap.optional(),
  optionalDependencies: dependencyMap.optional(),
  peerDependencies: dependencyMap.optional(),
  peerDependenciesMeta: z
    .record(packageName, z.looseObject({ optional: z.boolean().optional() }))
    .optional(),
  os: z.array(z.string()).optional(),
  cpu: z.array(z.string()).optional(),
  libc: z.array(z.string()).optional(),
  imports: z.record(z.string(), importsTarget).optional(),
  claudeCodeVersion: z.string().optional(),
});

export type Manifest = z.infer<typeof manifestSchema>;

// SQL migrations staged into every release. Tests assert this list stays an
// exact match of the migrations directory so a new migration cannot be left
// out of the package silently.
export const RUNTIME_MIGRATIONS = [
  'server/db/migrations/0001-bootstrap.sql',
  'server/db/migrations/0002-extensions.sql',
  'server/db/migrations/0003-agents.sql',
  'server/db/migrations/0004-pending-messages.sql',
  'server/db/migrations/0005-pending-messages-priority.sql',
  'server/db/migrations/0006-session-snapshot-indexes.sql',
  'server/db/migrations/0007-subagents.sql',
  'server/db/migrations/0008-git-worktrees.sql',
  'server/db/migrations/0009-git-commit-operations.sql',
  'server/db/migrations/0010-git-commit-operation-lifecycle.sql',
  'server/db/migrations/0011-runtime-hotpath-indexes.sql',
  'server/db/migrations/0012-scheduled-tasks.sql',
  'server/db/migrations/0013-schedule-triggers.sql',
  'server/db/migrations/0014-schedule-execution-preference.sql',
  'server/db/migrations/0015-schedule-model-effort.sql',
  'server/db/migrations/0016-channels.sql',
  'server/db/migrations/0017-channel-session-routing.sql',
  'server/db/migrations/0018-channel-execution-mode.sql',
  'server/db/migrations/0019-side-chats.sql',
  'server/db/migrations/0020-telegram-lifecycle.sql',
  'server/db/migrations/0021-telegram-text-batches.sql',
  'server/db/migrations/0022-live-plan-reviews.sql',
  'server/db/migrations/0023-project-session-refs.sql',
  'server/db/migrations/0024-session-deletion.sql',
  'server/db/migrations/0025-session-consumer-cutover.sql',
  'server/db/migrations/0026-schedule-script-executor.sql',
  'server/db/migrations/0027-schedule-telegram-chat.sql',
  'server/db/migrations/0028-git-worktree-directory-name.sql',
  'server/db/migrations/0029-project-tickets.sql',
  'server/db/migrations/0030-workbench-plugins.sql',
  'server/db/migrations/0031-trusted-host-plugins.sql',
  'server/db/migrations/0032-branch-orchestration.sql',
  'server/db/migrations/0033-branch-orchestration-timeline-and-coordinator.sql',
  'server/db/migrations/0034-ast-rule-preferences.sql',
  'server/db/migrations/0035-git-commit-reviews.sql',
  'server/db/migrations/0036-personal-memory.sql',
  'server/db/migrations/0037-memory-learning.sql',
  'server/db/migrations/0038-memory-experience.sql',
  'server/db/migrations/0039-memory-skills.sql',
  'server/db/migrations/0040-interop.sql',
  'server/db/migrations/0041-local-engines.sql',
  'server/db/migrations/0042-transcript-journal.sql',
  'server/db/migrations/0043-subagent-identity.sql',
] as const;
