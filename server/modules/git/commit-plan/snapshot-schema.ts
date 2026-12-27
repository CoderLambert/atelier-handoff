/**
 * @file 定义 AI 多提交规划快照的 Zod 契约、导出类型与共享常量。
 * @implementation 集中维护快照三态文件、索引条目、diff hunk 与依赖单元的严格 schema，供采集器与单元构建器共用。
 * @updated 2026-12-27T04:16:00-06:00
 */
import { z } from 'zod';
import { gitOid, gitPath } from '#shared/git/git-workbench.js';

export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export const fileModeSchema = z.string().regex(/^[0-7]{6}$/u);

export const gitCommitPlanReasonSchema = z.enum([
  'restrictedPath',
  'unreadable',
  'tooLarge',
  'budget',
  'specialFile',
  'specialMode',
  'conflict',
  'indexFlags',
  'intentToAdd',
  'attributes',
  'rename',
  'copy',
  'binary',
  'addition',
  'deletion',
  'modeChange',
  'lineEndings',
  'diffLimit',
]);

/** Content is server-owned. Only text from supported units belongs in model context. */
export const gitCommitPlanFileStateSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('missing') }),
  z.strictObject({
    kind: z.literal('file'),
    mode: fileModeSchema,
    oid: gitOid,
    digest: digestSchema,
    size: z.int().nonnegative(),
    encoding: z.enum(['utf8', 'base64']),
    content: z.string(),
  }),
  z.strictObject({
    kind: z.literal('unavailable'),
    reason: gitCommitPlanReasonSchema,
    mode: fileModeSchema.nullable(),
    oid: gitOid.nullable(),
    fingerprint: digestSchema,
  }),
]);

export const gitCommitPlanIndexEntrySchema = z.strictObject({
  path: gitPath,
  mode: fileModeSchema,
  oid: gitOid,
  stage: z.int().min(0).max(3),
  flags: z.int().nonnegative(),
});

export const gitCommitPlanStatusSchema = z.strictObject({
  path: z.string(), // Embedded repositories can be reported with a trailing slash.
  previousPath: gitPath.optional(),
  index: z.string().length(1),
  worktree: z.string().length(1),
  kind: z.enum(['tracked', 'untracked', 'conflict']),
});

export const gitCommitPlanFileSchema = z.strictObject({
  id: digestSchema,
  path: gitPath,
  previousPath: gitPath.optional(),
  statuses: z.array(gitCommitPlanStatusSchema),
  head: gitCommitPlanFileStateSchema,
  index: gitCommitPlanFileStateSchema,
  worktree: gitCommitPlanFileStateSchema,
  conflictStages: z.array(gitCommitPlanIndexEntrySchema),
  attributes: z.array(
    z.strictObject({ source: z.enum(['index', 'worktree']), name: z.string(), value: z.string() }),
  ),
});

export const gitCommitPlanHunkSchema = z.strictObject({
  oldStart: z.int().nonnegative(),
  oldLines: z.int().nonnegative(),
  newStart: z.int().nonnegative(),
  newLines: z.int().nonnegative(),
  lines: z.array(z.string()),
});

export const gitCommitPlanUnitSchema = z.strictObject({
  id: digestSchema,
  fileId: digestSchema,
  path: gitPath,
  previousPath: gitPath.optional(),
  layer: z.enum(['staged', 'unstaged', 'untracked', 'conflict']),
  kind: z.enum(['hunk', 'atomic', 'unsupported']),
  reason: gitCommitPlanReasonSchema.nullable(),
  /** All staged units touching this path must precede a workspace unit. */
  dependsOn: z.array(digestSchema),
  hunk: gitCommitPlanHunkSchema.nullable(),
});

export const gitCommitPlanSnapshotSchema = z.strictObject({
  formatVersion: z.literal(1),
  version: digestSchema,
  repositoryId: z.string(),
  rootIdentity: z.string(),
  adminIdentity: z.string(),
  objectFormat: z.enum(['sha1', 'sha256']),
  target: z.strictObject({ ref: z.string(), head: gitOid.nullable(), tree: gitOid.nullable() }),
  index: z.strictObject({
    fingerprint: digestSchema.nullable(),
    tree: gitOid.nullable(),
    treeUnavailableReason: z.enum(['conflict', 'specialMode']).nullable(),
    entries: z.array(gitCommitPlanIndexEntrySchema),
  }),
  configuration: z.string(),
  ignored: z.array(gitPath),
  files: z.array(gitCommitPlanFileSchema),
  units: z.array(gitCommitPlanUnitSchema),
});

export type GitCommitPlanReason = z.infer<typeof gitCommitPlanReasonSchema>;
export type GitCommitPlanFileState = z.infer<typeof gitCommitPlanFileStateSchema>;
export type GitCommitPlanIndexEntry = z.infer<typeof gitCommitPlanIndexEntrySchema>;
export type GitCommitPlanFile = z.infer<typeof gitCommitPlanFileSchema>;
export type GitCommitPlanHunk = z.infer<typeof gitCommitPlanHunkSchema>;
export type GitCommitPlanUnit = z.infer<typeof gitCommitPlanUnitSchema>;
export type GitCommitPlanSnapshot = z.infer<typeof gitCommitPlanSnapshotSchema>;

export const MAX_SNAPSHOT_METADATA = 32 * 1024 * 1024;
export const MAX_SNAPSHOT_CONTENT = 16 * 1024 * 1024;
export const MAX_SNAPSHOT_CANDIDATES = 15_000;
export const INDEX_INTENT_TO_ADD = 0x20000000;
export const INDEX_SKIP_WORKTREE = 0x40000000;
export const INDEX_ASSUME_UNCHANGED = 0x8000;
export const INDEX_RELEVANT_FLAGS =
  INDEX_INTENT_TO_ADD + INDEX_SKIP_WORKTREE + INDEX_ASSUME_UNCHANGED;
