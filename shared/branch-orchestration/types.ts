/**
 * @file 定义并行分支编排工作台的共享领域契约与校验模式。
 * @implementation 定义编排领域契约，并限制可恢复的未发送 Gemini 预填任务。区分失败重试与缺页恢复。
 * @updated 2027-01-02T14:50:58+08:00
 */
import { z } from 'zod';
import { desktopBrowserUrlSchema } from '../desktop/browser.js';

export const executorKindSchema = z.enum(['local-worktree', 'cloud-web']);
export type ExecutorKind = z.infer<typeof executorKindSchema>;

export const branchTaskStatusSchema = z.enum([
  'draft',
  'conflict_blocked',
  'launching',
  'prefilled',
  'running',
  'needs_human_auth',
  'needs_approval',
  'fallback_clipboard',
  'ready_for_verify',
  'verifying',
  'verified',
  'needs_human_review',
  'merged',
  'closed',
  'failed',
]);
export type BranchTaskStatus = z.infer<typeof branchTaskStatusSchema>;

export const orchestrationWaveStatusSchema = z.enum([
  'planning',
  'active',
  'verifying',
  'merged',
  'archived',
]);
export type OrchestrationWaveStatus = z.infer<typeof orchestrationWaveStatusSchema>;

export const cloudApprovalActionSchema = z.strictObject({
  role: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(240),
  contextSummary: z.string().max(500).optional(),
  kind: z.enum(['approve', 'reject', 'other']),
});
export type CloudApprovalAction = z.infer<typeof cloudApprovalActionSchema>;

export const cloudApprovalRequestSchema = z.strictObject({
  id: z.string().min(1),
  detectedAt: z.string().min(1),
  summary: z.string().min(1).max(2_000),
  riskLevel: z.enum(['low', 'high', 'unknown']),
  actions: z.array(cloudApprovalActionSchema).min(1).max(12),
});
export type CloudApprovalRequest = z.infer<typeof cloudApprovalRequestSchema>;

export const localBindingSchema = z.strictObject({
  worktreeId: z.string().min(1),
  worktreePath: z.string().min(1),
  sessionId: z.string().min(1).optional(),
});
export type LocalBinding = z.infer<typeof localBindingSchema>;

export const cloudBindingSchema = z.strictObject({
  providerId: z.string().min(1),
  entryUrl: desktopBrowserUrlSchema,
  sessionKind: z.enum(['task', 'chat']),
  launchMode: z.enum(['prefill', 'auto-send']),
  repoConnected: z.boolean(),
  remoteBranchName: z.string().trim().min(1).max(255).optional(),
  tabId: z.uuid().optional(),
  sessionUrl: desktopBrowserUrlSchema.optional(),
  turnCount: z.int().nonnegative(),
  maxTurns: z.int().min(1).max(20),
  lastAssistantDigest: z.string().max(4_000).optional(),
  submissionUnconfirmed: z.literal(true).optional(),
});
export type CloudBinding = z.infer<typeof cloudBindingSchema>;

export const branchGitStateSchema = z.strictObject({
  remoteBranchExists: z.boolean().optional(),
  latestCommit: z.string().min(7).max(64).optional(),
  aheadOfParent: z.int().nonnegative(),
  behindParent: z.int().nonnegative(),
  outOfScopeFiles: z.array(z.string()).optional(),
  lastFetchedAt: z.string().min(1).optional(),
});
export type BranchGitState = z.infer<typeof branchGitStateSchema>;

export const orchestrationWaveSchema = z.strictObject({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().trim().min(1).max(240),
  parentBranch: z.string().trim().min(1).max(255),
  baseCommit: z.string().trim().min(7).max(64),
  checkpointCommit: z.string().trim().min(7).max(64).nullable().optional(),
  designDocPath: z.string().trim().min(1).max(1_024).nullable().optional(),
  coordinatorSessionId: z.string().trim().min(1).max(128).nullable().optional(),
  status: orchestrationWaveStatusSchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type OrchestrationWave = z.infer<typeof orchestrationWaveSchema>;

export const branchTaskCardSchema = z.strictObject({
  id: z.string().min(1),
  waveId: z.string().min(1),
  ticketId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(1).max(240),
  branchName: z.string().trim().min(1).max(255),
  baseCommit: z.string().trim().min(7).max(64),
  executor: executorKindSchema,
  status: branchTaskStatusSchema,
  exclusivePaths: z.array(z.string().trim().min(1)),
  sharedAppendPaths: z.array(z.string().trim().min(1)),
  verificationCommands: z.array(z.string().trim().min(1)),
  promptText: z.string().max(32_000),
  dependsOnTaskIds: z.array(z.string().min(1)),
  localBinding: localBindingSchema.nullable().optional(),
  cloudBinding: cloudBindingSchema.nullable().optional(),
  pendingApproval: cloudApprovalRequestSchema.nullable().optional(),
  gitState: branchGitStateSchema.nullable().optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type BranchTaskCard = z.infer<typeof branchTaskCardSchema>;

type PrefillTask = Pick<BranchTaskCard, 'status' | 'executor' | 'cloudBinding' | 'pendingApproval'>;
export function recoverablePrefillTab(task: PrefillTask) {
  return task.status === 'prefilled' ? unsentTab(task) : undefined;
}
export function retryablePrefillTab(task: PrefillTask) {
  return ['fallback_clipboard', 'failed'].includes(task.status) ? unsentTab(task) : undefined;
}
function unsentTab(
  task: Pick<BranchTaskCard, 'status' | 'executor' | 'cloudBinding' | 'pendingApproval'>,
) {
  const b = task.cloudBinding;
  if (
    task.executor === 'cloud-web' &&
    !task.pendingApproval &&
    b?.providerId === 'gemini-web' &&
    b.launchMode === 'prefill' &&
    b.sessionKind === 'task' &&
    !b.sessionUrl &&
    !b.submissionUnconfirmed &&
    b.turnCount === 0
  )
    return b.tabId;
}

export const pathConflictSchema = z.strictObject({
  taskAId: z.string().min(1),
  taskBId: z.string().min(1),
  patternA: z.string().min(1),
  patternB: z.string().min(1),
  reason: z.enum(['exact', 'prefix_or_glob_overlap']),
});
export type PathConflict = z.infer<typeof pathConflictSchema>;

export const gitPreflightIssueCodeSchema = z.enum([
  'LOCAL_BRANCH_MISSING',
  'REMOTE_BRANCH_MISSING',
  'LOCAL_AHEAD_OF_REMOTE',
  'LOCAL_BEHIND_REMOTE',
  'GIT_COMMAND_FAILED',
]);
export type GitPreflightIssueCode = z.infer<typeof gitPreflightIssueCodeSchema>;

export const gitPreflightIssueSchema = z.strictObject({
  code: gitPreflightIssueCodeSchema,
  message: z.string().min(1),
  suggestedCommand: z.string().optional(),
});
export type GitPreflightIssue = z.infer<typeof gitPreflightIssueSchema>;

export const gitPreflightResultSchema = z.strictObject({
  ok: z.boolean(),
  parentBranch: z.string().min(1),
  remoteRef: z.string().min(1),
  localHead: z.string().optional(),
  remoteHead: z.string().optional(),
  aheadCount: z.int().nonnegative(),
  behindCount: z.int().nonnegative(),
  issues: z.array(gitPreflightIssueSchema),
});
export type GitPreflightResult = z.infer<typeof gitPreflightResultSchema>;

export const branchTaskRuntimeMetaSchema = z.looseObject({
  stalled: z.boolean(),
  stalledSince: z.string().nullable().optional(),
  pausedByHuman: z.boolean(),
  tabDetached: z.boolean(),
  lastError: z.string().nullable().optional(),
});
export type BranchTaskRuntimeMeta = z.infer<typeof branchTaskRuntimeMetaSchema>;

export const actionableEventKindSchema = z.enum([
  'needs_approval',
  'needs_human_auth',
  'ready_for_verify',
  'failed',
  'needs_human_review',
  'stalled',
]);
export type ActionableEventKind = z.infer<typeof actionableEventKindSchema>;

export const actionableEventSchema = z.looseObject({
  id: z.string(),
  fingerprint: z.string(),
  kind: actionableEventKindSchema,
  projectId: z.string(),
  waveId: z.string(),
  taskId: z.string(),
  branchName: z.string(),
  title: z.string(),
  message: z.string(),
  createdAt: z.string(),
});
export type ActionableEvent = z.infer<typeof actionableEventSchema>;

export const waveTimelineCategorySchema = z.enum(['git', 'verify', 'execution', 'coordination']);
export type WaveTimelineCategory = z.infer<typeof waveTimelineCategorySchema>;

export const waveTimelineActorSchema = z.enum([
  'system',
  'user',
  'cloud-agent',
  'coordinator-agent',
]);
export type WaveTimelineActor = z.infer<typeof waveTimelineActorSchema>;

export const waveTimelineEventSchema = z.looseObject({
  id: z.int().positive(),
  waveId: z.string(),
  taskId: z.string().nullable().optional(),
  category: waveTimelineCategorySchema,
  kind: z.string(),
  actor: waveTimelineActorSchema,
  title: z.string(),
  summary: z.string().nullable().optional(),
  commitSha: z.string().nullable().optional(),
  logStreamId: z.string().nullable().optional(),
  sessionId: z.string().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).nullable().optional(),
  createdAt: z.string(),
});
export type WaveTimelineEvent = z.infer<typeof waveTimelineEventSchema>;

export const SUPPORTED_CLOUD_PROVIDER_IDS = ['gemini-web', 'claude-web'] as const;
export const supportedCloudProviderIdSchema = z.enum(SUPPORTED_CLOUD_PROVIDER_IDS);
export type SupportedCloudProviderId = z.infer<typeof supportedCloudProviderIdSchema>;

export const designDocWatchEventSchema = z.looseObject({
  waveId: z.string().min(1),
  designDocPath: z.string().min(1),
  hasChanges: z.boolean(),
  diffSummary: z.string(),
  diffExcerpt: z.string(),
  affectedTaskIds: z.array(z.string()),
  detectedAt: z.string().min(1),
});
export type DesignDocWatchEvent = z.infer<typeof designDocWatchEventSchema>;

export const designDocWatchStateSchema = z.looseObject({
  waveId: z.string().min(1),
  designDocPath: z.string().min(1),
  watching: z.boolean(),
  lastCheckedAt: z.string().nullable(),
  lastEvent: designDocWatchEventSchema.nullable(),
});
export type DesignDocWatchState = z.infer<typeof designDocWatchStateSchema>;
