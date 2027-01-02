/**
 * @file 定义并行分支编排波次创建、状态更新、详情快照与任务发射契约。
 * @implementation 定义波次请求与响应，排队恢复预填时携带原标签标识及任务版本。原页重试校验版本。
 * @updated 2027-01-02T14:50:58+08:00
 */
import { z } from 'zod';
import { logStreamStatusSchema } from '../log-streams/index.js';
import { cloudSessionLaunchResultItemSchema } from '../desktop/cloud-sessions.js';
import {
  branchTaskCardSchema,
  branchTaskStatusSchema,
  cloudBindingSchema,
  executorKindSchema,
  gitPreflightResultSchema,
  localBindingSchema,
  orchestrationWaveSchema,
  orchestrationWaveStatusSchema,
  pathConflictSchema,
} from './types.js';

export const createBranchTaskInputSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  ticketId: z.string().trim().min(1).max(128).nullable().optional(),
  title: z.string().trim().min(1).max(240),
  branchName: z.string().trim().min(1).max(255),
  executor: executorKindSchema,
  exclusivePaths: z.array(z.string().trim().min(1)).default([]),
  sharedAppendPaths: z.array(z.string().trim().min(1)).default([]),
  verificationCommands: z.array(z.string().trim().min(1)).default([]),
  promptText: z.string().max(32_000).default(''),
  dependsOnTaskIds: z.array(z.string().trim().min(1)).default([]),
  localBinding: localBindingSchema.nullable().optional(),
  cloudBinding: cloudBindingSchema.nullable().optional(),
});
export type CreateBranchTaskInput = z.infer<typeof createBranchTaskInputSchema>;

export const createWaveRequestSchema = z.strictObject({
  projectId: z.string().trim().min(1),
  title: z.string().trim().min(1).max(240),
  parentBranch: z.string().trim().min(1).max(255),
  designDocPath: z.string().trim().min(1).max(1_024).nullable().optional(),
  tasks: z.array(createBranchTaskInputSchema).max(24).default([]),
});
export type CreateWaveRequest = z.infer<typeof createWaveRequestSchema>;

export const updateWaveStatusRequestSchema = z.strictObject({
  status: orchestrationWaveStatusSchema,
  checkpointCommit: z.string().trim().min(7).max(64).nullable().optional(),
});
export type UpdateWaveStatusRequest = z.infer<typeof updateWaveStatusRequestSchema>;

export const updateTaskStatusRequestSchema = z.strictObject({
  status: branchTaskStatusSchema,
});
export type UpdateTaskStatusRequest = z.infer<typeof updateTaskStatusRequestSchema>;

export const launchWaveCloudTasksRequestSchema = z.strictObject({
  providerId: z.string().trim().min(1).default('gemini-web'),
  sessionKind: z.enum(['task', 'chat']).default('task'),
  mode: z.enum(['prefill', 'auto-send']).default('prefill'),
  retryPrefill: z.strictObject({ tabId: z.uuid(), updatedAt: z.string().min(1) }).optional(),
  queue: z
    .strictObject({
      limit: z.int().min(1).max(8),
      versions: z
        .array(
          z.strictObject({
            id: z.string().min(1),
            updatedAt: z.string().min(1),
            restoreTabId: z.uuid().optional(),
          }),
        )
        .min(1)
        .max(8),
    })
    .optional(),
  staggerMs: z.int().min(0).max(15_000).default(2_000),
  taskIds: z.array(z.string().trim().min(1)).max(16).optional(),
});
export type LaunchWaveCloudTasksRequest = z.infer<typeof launchWaveCloudTasksRequestSchema>;

export const verificationCommandResultSchema = z.looseObject({
  command: z.string(),
  exitCode: z.int(),
  timedOut: z.boolean(),
  durationMs: z.number().nonnegative(),
  output: z.string(),
});
export type VerificationCommandResult = z.infer<typeof verificationCommandResultSchema>;

export const mergeMatrixEntrySchema = z.looseObject({
  taskId: z.string(),
  branchName: z.string(),
  headCommit: z.string(),
  ok: z.boolean(),
  conflictedFiles: z.array(z.string()),
  message: z.string().optional(),
});
export type MergeMatrixEntry = z.infer<typeof mergeMatrixEntrySchema>;

export const taskVerificationTriageKindSchema = z.enum([
  'sub_branch',
  'likely_baseline',
  'unknown',
]);
export type TaskVerificationTriageKind = z.infer<typeof taskVerificationTriageKindSchema>;

export const taskVerificationTriageSchema = z.looseObject({
  kind: taskVerificationTriageKindSchema,
  reasons: z.array(z.string()),
  referencedOutsidePaths: z.array(z.string()),
});
export type TaskVerificationTriage = z.infer<typeof taskVerificationTriageSchema>;

export const taskVerificationSnapshotSchema = z.looseObject({
  taskId: z.string(),
  waveId: z.string(),
  streamId: z.string(),
  status: logStreamStatusSchema,
  headCommit: z.string().optional(),
  diffBase: z.string().optional(),
  outOfScopeFiles: z.array(z.string()),
  lockfileChanged: z.boolean(),
  commandResults: z.array(verificationCommandResultSchema),
  failedCommand: verificationCommandResultSchema.optional(),
  triage: taskVerificationTriageSchema.optional(),
  error: z.string().optional(),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
});
export type TaskVerificationSnapshot = z.infer<typeof taskVerificationSnapshotSchema>;

export const waveDryRunSnapshotSchema = z.looseObject({
  waveId: z.string(),
  streamId: z.string(),
  status: logStreamStatusSchema,
  ok: z.boolean().optional(),
  parentBranch: z.string(),
  parentHead: z.string().optional(),
  entries: z.array(mergeMatrixEntrySchema),
  integrationResults: z.array(verificationCommandResultSchema),
  error: z.string().optional(),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
});
export type WaveDryRunSnapshot = z.infer<typeof waveDryRunSnapshotSchema>;

export const parentSyncStatusSchema = z.looseObject({
  parentHead: z.string(),
  outdatedTaskIds: z.array(z.string()),
});
export type ParentSyncStatus = z.infer<typeof parentSyncStatusSchema>;

export const parentSyncBranchResultSchema = z.looseObject({
  taskId: z.string(),
  branchName: z.string(),
  ok: z.boolean(),
  alreadyUpToDate: z.boolean().optional(),
  mergedCommit: z.string().optional(),
  pushed: z.boolean().optional(),
  conflictedFiles: z.array(z.string()),
  reverifyStreamId: z.string().optional(),
  error: z.string().optional(),
});
export type ParentSyncBranchResult = z.infer<typeof parentSyncBranchResultSchema>;

export const waveParentSyncSnapshotSchema = z.looseObject({
  waveId: z.string(),
  streamId: z.string(),
  status: logStreamStatusSchema,
  parentBranch: z.string(),
  parentHead: z.string().optional(),
  results: z.array(parentSyncBranchResultSchema),
  error: z.string().optional(),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
});
export type WaveParentSyncSnapshot = z.infer<typeof waveParentSyncSnapshotSchema>;

export const branchWaveDetailSchema = z.looseObject({
  wave: orchestrationWaveSchema,
  tasks: z.array(branchTaskCardSchema),
  conflicts: z.array(pathConflictSchema),
  taskVerifications: z.record(z.string(), taskVerificationSnapshotSchema).optional(),
  latestDryRun: waveDryRunSnapshotSchema.nullable().optional(),
  parentSyncStatus: parentSyncStatusSchema.nullable().optional(),
  latestParentSync: waveParentSyncSnapshotSchema.nullable().optional(),
});
export type BranchWaveDetail = z.infer<typeof branchWaveDetailSchema>;

export const branchWaveListResponseSchema = z.looseObject({
  waves: z.array(orchestrationWaveSchema),
});
export type BranchWaveListResponse = z.infer<typeof branchWaveListResponseSchema>;

export const launchWaveCloudTasksResponseSchema = z.looseObject({
  preflight: gitPreflightResultSchema,
  results: z.array(cloudSessionLaunchResultItemSchema),
  detail: branchWaveDetailSchema,
});
export type LaunchWaveCloudTasksResponse = z.infer<typeof launchWaveCloudTasksResponseSchema>;

export const closeBranchTaskResponseSchema = z.strictObject({
  taskId: z.string(),
  status: branchTaskStatusSchema,
  closedTabId: z.string().nullable(),
  detail: branchWaveDetailSchema,
});
export type CloseBranchTaskResponse = z.infer<typeof closeBranchTaskResponseSchema>;

export const cleanupMergedTasksResponseSchema = z.strictObject({
  cleanedTaskIds: z.array(z.string()),
  closedTabIds: z.array(z.string()),
  detail: branchWaveDetailSchema,
});
export type CleanupMergedTasksResponse = z.infer<typeof cleanupMergedTasksResponseSchema>;

export const launchWaveLocalTasksRequestSchema = z.strictObject({
  taskIds: z.array(z.string().trim().min(1)).max(16).optional(),
  baseRef: z.string().trim().min(1).max(255).optional(),
  createBranchIfMissing: z.boolean().default(true),
  linkNodeModules: z.boolean().default(true),
});
export type LaunchWaveLocalTasksRequest = z.infer<typeof launchWaveLocalTasksRequestSchema>;

export const launchLocalTaskResultItemSchema = z.looseObject({
  taskId: z.string().min(1),
  branchName: z.string().min(1),
  status: z.enum(['launched', 'reused', 'failed']),
  worktreeId: z.string().min(1).optional(),
  worktreePath: z.string().min(1).optional(),
  baseCommit: z.string().min(7).max(64).optional(),
  error: z.string().optional(),
});
export type LaunchLocalTaskResultItem = z.infer<typeof launchLocalTaskResultItemSchema>;

export const launchWaveLocalTasksResponseSchema = z.looseObject({
  results: z.array(launchLocalTaskResultItemSchema),
  detail: branchWaveDetailSchema,
});
export type LaunchWaveLocalTasksResponse = z.infer<typeof launchWaveLocalTasksResponseSchema>;
