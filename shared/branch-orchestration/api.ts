/**
 * @file 定义并行分支编排服务与 HTTP 接口的请求与响应 Zod 契约。
 * @implementation 供服务端 HTTP 路由、服务层与前端 typed API client 共用，保证波次创建、任务编辑、Preflight 校验与云端批量发射的类型一致。
 * @updated 2026-12-25T20:50:00-08:00
 */
import { z } from 'zod';
import { desktopBrowserUrlSchema } from '../desktop/browser.js';
import { logStreamMetaSchema, logStreamStatusSchema } from '../log-streams/index.js';
import {
  branchTaskCardSchema,
  actionableEventSchema,
  branchTaskStatusSchema,
  cloudApprovalRequestSchema,
  cloudBindingSchema,
  executorKindSchema,
  gitPreflightResultSchema,
  localBindingSchema,
  orchestrationWaveSchema,
  orchestrationWaveStatusSchema,
  pathConflictSchema,
  waveTimelineActorSchema,
  waveTimelineCategorySchema,
  waveTimelineEventSchema,
} from './types.js';
import { cloudSessionLaunchResultItemSchema } from '../desktop/cloud-sessions.js';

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

export const verifyBranchTaskRequestSchema = z.strictObject({
  remoteName: z.string().trim().min(1).max(128).optional(),
  fetchRemote: z.boolean().optional(),
  commandTimeoutMs: z.int().min(1_000).max(600_000).optional(),
  autoFeedbackOnFailure: z.boolean().optional(),
});
export type VerifyBranchTaskRequest = z.infer<typeof verifyBranchTaskRequestSchema>;

export const verifyBranchTaskResponseSchema = z.looseObject({
  ok: z.boolean(),
  streamId: z.string().optional(),
  task: branchTaskCardSchema,
  detail: branchWaveDetailSchema,
  headCommit: z.string(),
  changedFiles: z.array(z.string()),
  outOfScopeFiles: z.array(z.string()),
  lockfileChanged: z.boolean(),
  commandResults: z.array(verificationCommandResultSchema),
  feedbackSent: z.boolean().optional(),
  feedbackError: z.string().optional(),
});
export type VerifyBranchTaskResponse = z.infer<typeof verifyBranchTaskResponseSchema>;

export const startVerifyBranchTaskResponseSchema = z.looseObject({
  started: z.boolean(),
  streamId: z.string(),
  meta: logStreamMetaSchema,
  detail: branchWaveDetailSchema,
});
export type StartVerifyBranchTaskResponse = z.infer<typeof startVerifyBranchTaskResponseSchema>;

export const dryRunMergeWaveRequestSchema = z.strictObject({
  taskIds: z.array(z.string().trim().min(1)).max(24).optional(),
  remoteName: z.string().trim().min(1).max(128).optional(),
  runIntegrationCommands: z.array(z.string().trim().min(1)).max(8).optional(),
  commandTimeoutMs: z.int().min(1_000).max(600_000).optional(),
});
export type DryRunMergeWaveRequest = z.infer<typeof dryRunMergeWaveRequestSchema>;

export const dryRunMergeWaveResponseSchema = z.looseObject({
  ok: z.boolean(),
  streamId: z.string().optional(),
  parentBranch: z.string(),
  parentHead: z.string(),
  entries: z.array(mergeMatrixEntrySchema),
  integrationResults: z.array(verificationCommandResultSchema),
});
export type DryRunMergeWaveResponse = z.infer<typeof dryRunMergeWaveResponseSchema>;

export const startDryRunMergeWaveResponseSchema = z.looseObject({
  started: z.boolean(),
  streamId: z.string(),
  meta: logStreamMetaSchema,
  detail: branchWaveDetailSchema,
});
export type StartDryRunMergeWaveResponse = z.infer<typeof startDryRunMergeWaveResponseSchema>;

export const mergeWaveRequestSchema = z.strictObject({
  taskIds: z.array(z.string().trim().min(1)).max(24).optional(),
  remoteName: z.string().trim().min(1).max(128).optional(),
  allowNonVerified: z.boolean().optional(),
});
export type MergeWaveRequest = z.infer<typeof mergeWaveRequestSchema>;

export const mergeWaveResponseSchema = z.strictObject({
  ok: z.boolean(),
  parentBranch: z.string(),
  checkpointCommit: z.string(),
  headCommit: z.string(),
  mergedTaskIds: z.array(z.string()),
  mergeCommits: z.array(
    z.strictObject({
      taskId: z.string(),
      branchName: z.string(),
      mergeCommit: z.string(),
    }),
  ),
  detail: branchWaveDetailSchema,
});
export type MergeWaveResponse = z.infer<typeof mergeWaveResponseSchema>;

export const rollbackWaveMergeRequestSchema = z.strictObject({
  remoteName: z.string().trim().min(1).max(128).optional(),
  strategy: z.enum(['auto', 'revert', 'reset']).optional(),
  confirmReset: z.boolean().optional(),
});
export type RollbackWaveMergeRequest = z.infer<typeof rollbackWaveMergeRequestSchema>;

export const rollbackWaveMergeResponseSchema = z.strictObject({
  strategy: z.enum(['revert', 'reset']),
  previousHead: z.string(),
  currentHead: z.string(),
  revertedCommits: z.array(z.string()),
  detail: branchWaveDetailSchema,
});
export type RollbackWaveMergeResponse = z.infer<typeof rollbackWaveMergeResponseSchema>;

export const pollWaveCloudSessionsRequestSchema = z.strictObject({
  taskIds: z.array(z.string().trim().min(1)).max(24).optional(),
  captureThumbnails: z.boolean().optional(),
  settleMs: z.int().min(1_000).max(120_000).optional(),
  remoteName: z.string().trim().min(1).max(128).optional(),
});
export type PollWaveCloudSessionsRequest = z.infer<typeof pollWaveCloudSessionsRequestSchema>;

export const cloudTaskPollErrorKindSchema = z.enum([
  'human_controlled',
  'tab_detached',
  'transient',
]);
export type CloudTaskPollErrorKind = z.infer<typeof cloudTaskPollErrorKindSchema>;

export const cloudTaskPollResultSchema = z.looseObject({
  taskId: z.string(),
  branchName: z.string(),
  previousStatus: branchTaskStatusSchema,
  status: branchTaskStatusSchema,
  settled: z.boolean(),
  settledDurationMs: z.int().nonnegative(),
  newCommit: z.string().optional(),
  pendingApproval: cloudApprovalRequestSchema.nullable(),
  thumbnailDataUrl: z
    .string()
    .max(4_000_000)
    .refine((v) => v.startsWith('data:image/png;base64,'), 'Invalid PNG data URL')
    .optional(),
  message: z.string(),
  digest: z.string().optional(),
  stopButtonPresent: z.boolean().optional(),
  inputEditable: z.boolean().optional(),
  authHost: z.string().optional(),
  pollErrorKind: cloudTaskPollErrorKindSchema.optional(),
});
export type CloudTaskPollResult = z.infer<typeof cloudTaskPollResultSchema>;

export const pollWaveCloudSessionsResponseSchema = z.strictObject({
  waveId: z.string(),
  polledAt: z.string(),
  results: z.array(cloudTaskPollResultSchema),
  detail: branchWaveDetailSchema,
});
export type PollWaveCloudSessionsResponse = z.infer<typeof pollWaveCloudSessionsResponseSchema>;

export const sendCloudTaskFollowUpRequestSchema = z.strictObject({
  promptText: z.string().trim().min(1).max(32_000),
});
export type SendCloudTaskFollowUpRequest = z.infer<typeof sendCloudTaskFollowUpRequestSchema>;

export const sendCloudTaskFollowUpResponseSchema = z.strictObject({
  taskId: z.string(),
  status: branchTaskStatusSchema,
  turnCount: z.int().nonnegative(),
  maxTurns: z.int().min(1).max(20),
  detail: branchWaveDetailSchema,
});
export type SendCloudTaskFollowUpResponse = z.infer<typeof sendCloudTaskFollowUpResponseSchema>;

export const resolveCloudTaskApprovalRequestSchema = z.strictObject({
  action: z.enum(['resume', 'mark_needs_review', 'remote_approve']),
  approvalId: z.string().trim().min(1).max(128).optional(),
  actionName: z.string().trim().min(1).max(120).optional(),
});
export type ResolveCloudTaskApprovalRequest = z.infer<typeof resolveCloudTaskApprovalRequestSchema>;

export const feedbackTaskFailureRequestSchema = z.strictObject({
  commandResults: z.array(verificationCommandResultSchema).max(20).optional(),
  outOfScopeFiles: z.array(z.string().trim().min(1)).max(100).optional(),
  extraNote: z.string().trim().max(2_000).optional(),
});
export type FeedbackTaskFailureRequest = z.infer<typeof feedbackTaskFailureRequestSchema>;

export const designDocDiffDraftSchema = z.strictObject({
  taskId: z.string(),
  branchName: z.string(),
  title: z.string(),
  matchedReasons: z.array(z.string()),
  suggestedPrompt: z.string().max(32_000),
  currentTurnCount: z.int().nonnegative(),
  currentMaxTurns: z.int().min(1).max(20),
});
export type DesignDocDiffDraft = z.infer<typeof designDocDiffDraftSchema>;

export const planDesignDocDiffRequestSchema = z.strictObject({
  designDocPath: z.string().trim().min(1).max(1_024).optional(),
});
export type PlanDesignDocDiffRequest = z.infer<typeof planDesignDocDiffRequestSchema>;

export const planDesignDocDiffResponseSchema = z.strictObject({
  designDocPath: z.string(),
  baseCommit: z.string(),
  hasChanges: z.boolean(),
  diffSummary: z.string(),
  diffExcerpt: z.string(),
  drafts: z.array(designDocDiffDraftSchema),
});
export type PlanDesignDocDiffResponse = z.infer<typeof planDesignDocDiffResponseSchema>;

export const dispatchDesignDocDeltaItemSchema = z.strictObject({
  taskId: z.string().trim().min(1).max(128),
  promptText: z.string().trim().min(1).max(32_000),
});
export type DispatchDesignDocDeltaItem = z.infer<typeof dispatchDesignDocDeltaItemSchema>;

export const dispatchDesignDocDeltaRequestSchema = z.strictObject({
  items: z.array(dispatchDesignDocDeltaItemSchema).min(1).max(24),
  extendMaxTurns: z.boolean().default(true),
});
export type DispatchDesignDocDeltaRequest = z.infer<typeof dispatchDesignDocDeltaRequestSchema>;

export const dispatchDesignDocDeltaResultItemSchema = z.strictObject({
  taskId: z.string(),
  ok: z.boolean(),
  status: branchTaskStatusSchema,
  turnCount: z.int().nonnegative().optional(),
  maxTurns: z.int().min(1).max(20).optional(),
  error: z.string().optional(),
});
export type DispatchDesignDocDeltaResultItem = z.infer<
  typeof dispatchDesignDocDeltaResultItemSchema
>;

export const dispatchDesignDocDeltaResponseSchema = z.strictObject({
  results: z.array(dispatchDesignDocDeltaResultItemSchema),
  detail: branchWaveDetailSchema,
});
export type DispatchDesignDocDeltaResponse = z.infer<typeof dispatchDesignDocDeltaResponseSchema>;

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

export const activeWaveTaskSummarySchema = z.looseObject({
  taskId: z.string(),
  waveId: z.string(),
  title: z.string(),
  branchName: z.string(),
  executor: executorKindSchema,
  status: branchTaskStatusSchema,
  tabId: z.string().optional(),
  sessionUrl: z.string().optional(),
  commitSha: z.string().optional(),
  turnCount: z.int().nonnegative(),
  maxTurns: z.int().min(1),
  pendingApproval: cloudApprovalRequestSchema.nullable(),
  stalled: z.boolean(),
  stalledSince: z.string().nullable().optional(),
  pausedByHuman: z.boolean(),
  tabDetached: z.boolean(),
  lastError: z.string().nullable().optional(),
  needsAttention: z.boolean(),
});
export type ActiveWaveTaskSummary = z.infer<typeof activeWaveTaskSummarySchema>;

export const activeWaveSummarySchema = z.looseObject({
  waveId: z.string(),
  projectId: z.string(),
  title: z.string(),
  parentBranch: z.string(),
  status: orchestrationWaveStatusSchema,
  autoScheduled: z.boolean(),
  nextPollInSec: z.int().nonnegative().nullable(),
  unacknowledgedEventCount: z.int().nonnegative(),
  tasks: z.array(activeWaveTaskSummarySchema),
});
export type ActiveWaveSummary = z.infer<typeof activeWaveSummarySchema>;

export const activeBranchWaveSummaryResponseSchema = z.looseObject({
  projectId: z.string(),
  autoScheduled: z.boolean(),
  nextPollInSec: z.int().nonnegative().nullable(),
  unacknowledgedEventCount: z.int().nonnegative(),
  waves: z.array(activeWaveSummarySchema),
  tasksByTabId: z.record(z.string(), activeWaveTaskSummarySchema),
});
export type ActiveBranchWaveSummaryResponse = z.infer<typeof activeBranchWaveSummaryResponseSchema>;

export const actionableEventsResponseSchema = z.looseObject({
  projectId: z.string(),
  events: z.array(actionableEventSchema),
});
export type ActionableEventsResponse = z.infer<typeof actionableEventsResponseSchema>;

export const syncCloudSessionRequestSchema = z.strictObject({
  tabId: z.uuid().optional(),
  sessionUrl: desktopBrowserUrlSchema.optional(),
});
export type SyncCloudSessionRequest = z.infer<typeof syncCloudSessionRequestSchema>;

export const listWaveTimelineResponseSchema = z.looseObject({
  waveId: z.string(),
  events: z.array(waveTimelineEventSchema),
  hasMore: z.boolean(),
  nextBeforeId: z.int().positive().nullable().optional(),
});
export type ListWaveTimelineResponse = z.infer<typeof listWaveTimelineResponseSchema>;

export const createWaveTimelineNoteRequestSchema = z.strictObject({
  taskId: z.string().trim().min(1).max(128).nullable().optional(),
  category: waveTimelineCategorySchema.default('coordination'),
  actor: waveTimelineActorSchema.default('user'),
  title: z.string().trim().min(1).max(240),
  summary: z.string().trim().max(4_000).nullable().optional(),
  tag: z.enum(['baseline_issue', 'sub_branch_issue', 'note']).optional(),
});
export type CreateWaveTimelineNoteRequest = z.infer<typeof createWaveTimelineNoteRequestSchema>;

export const createWaveTimelineNoteResponseSchema = z.looseObject({
  event: waveTimelineEventSchema,
});
export type CreateWaveTimelineNoteResponse = z.infer<typeof createWaveTimelineNoteResponseSchema>;

export const openCoordinatorSessionRequestSchema = z.strictObject({
  taskId: z.string().trim().min(1).max(128).optional(),
  streamId: z.string().trim().min(1).max(128).optional(),
  note: z.string().trim().max(4_000).optional(),
});
export type OpenCoordinatorSessionRequest = z.infer<typeof openCoordinatorSessionRequestSchema>;

export const openCoordinatorSessionResponseSchema = z.looseObject({
  sessionId: z.string(),
  reused: z.boolean(),
  parentBranch: z.string(),
  currentBranch: z.string().nullable().optional(),
  onParentBranch: z.boolean(),
  parentHead: z.string().optional(),
  draftText: z.string(),
  detail: branchWaveDetailSchema,
});
export type OpenCoordinatorSessionResponse = z.infer<typeof openCoordinatorSessionResponseSchema>;

export const startSyncParentRequestSchema = z.strictObject({
  taskIds: z.array(z.string().trim().min(1)).max(24).optional(),
  remoteName: z.string().trim().min(1).max(128).optional(),
  pushRemote: z.boolean().default(true),
  reverifyAfterSync: z.boolean().default(false),
});
export type StartSyncParentRequest = z.infer<typeof startSyncParentRequestSchema>;

export const startSyncParentResponseSchema = z.looseObject({
  waveId: z.string(),
  streamId: z.string(),
  alreadyRunning: z.boolean(),
  stream: logStreamMetaSchema,
  detail: branchWaveDetailSchema,
});
export type StartSyncParentResponse = z.infer<typeof startSyncParentResponseSchema>;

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
