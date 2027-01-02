/**
 * @file 定义云端会话轮询、跟进审批、父分支同步、时间线与协调会话的 Zod 契约。
 * @implementation 供服务端同步/监控接口与前端控制栏共用，复用 api-wave 中的波次详情与命令结果 schema。为可重试分屏提供任务版本。
 * @updated 2027-01-02T14:50:58+08:00
 */
import { z } from 'zod';
import { desktopBrowserUrlSchema } from '../desktop/browser.js';
import { logStreamMetaSchema } from '../log-streams/index.js';
import {
  actionableEventSchema,
  branchTaskStatusSchema,
  cloudApprovalRequestSchema,
  executorKindSchema,
  gitPreflightResultSchema,
  orchestrationWaveStatusSchema,
  waveTimelineActorSchema,
  waveTimelineCategorySchema,
  waveTimelineEventSchema,
} from './types.js';
import { branchWaveDetailSchema, verificationCommandResultSchema } from './api-wave.js';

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

export const activeWaveTaskSummarySchema = z.looseObject({
  retryPrefillVersion: z.string().optional(),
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

const localParentSyncStrategySchema = z.enum([
  'fetch_refspec',
  'worktree_ff_merge',
  'already_synced',
]);
export type LocalParentSyncStrategy = z.infer<typeof localParentSyncStrategySchema>;

export const syncLocalParentBranchResponseSchema = z.strictObject({
  waveId: z.string(),
  parentBranch: z.string(),
  previousHead: z.string(),
  newHead: z.string(),
  strategy: localParentSyncStrategySchema,
  updatedWaveBaseCommit: z.boolean(),
  updatedDraftTaskIds: z.array(z.string()),
  preflight: gitPreflightResultSchema,
  detail: branchWaveDetailSchema,
});
export type SyncLocalParentBranchResponse = z.infer<typeof syncLocalParentBranchResponseSchema>;
