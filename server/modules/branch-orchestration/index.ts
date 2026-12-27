/**
 * @file 并行分支编排后端领域模块对外入口（Barrel）。
 * @implementation 显式命名导出分支编排服务、冲突雷达、前置检查、隔离验收、Dry-Run/合并/回滚、云端监听与动作、调度器、时间线、协调会话与父分支同步公共接口，禁止 export *。
 * @updated 2026-12-26T15:40:00+08:00
 */
export {
  detectOutOfScopeFiles,
  detectWaveConflicts,
  normalizeRepoPath,
  pathMatchesPattern,
  patternsOverlap,
} from './git/conflict-radar.js';
export {
  runCloudGitPreflight,
  type GitCommandOutput,
  type GitCommandRunner,
} from './git/preflight.js';
export { isValidGitRefName, quoteShellArg } from './git/ref.js';
export {
  createBranchOrchestrationService,
  type BranchOrchestrationService,
  type BranchOrchestrationServiceDeps,
  type PollCloudTasksInternalOptions,
} from './service.js';
export {
  assertIsolatedWorktreeRoot,
  buildIsolatedCommandEnv,
  fetchRemoteBranch,
  linkRepoNodeModulesIfReusable,
  runIsolatedShellCommands,
} from './verification/isolated-exec.js';
export {
  inspectRemoteBranchGitState,
  runBranchPreviewVerification,
  type BranchPreviewVerificationInput,
  type BranchPreviewVerificationResult,
  type RemoteBranchGitInspection,
} from './verification/preview-runner.js';
export {
  dryRunMergeWave,
  type DryRunMergeWaveInput,
  type DryRunMergeWaveResult,
  type MergeTargetBranch,
} from './merge/dry-run.js';
export {
  mergeWaveToParent,
  type MergeWaveToParentInput,
  type MergeWaveToParentResult,
} from './merge/execute.js';
export {
  rollbackWaveMerge,
  type RollbackWaveMergeInput,
  type RollbackWaveMergeResult,
} from './merge/rollback.js';
export {
  DEFAULT_SETTLE_MS,
  createCloudSessionWatcher,
  type PollCloudTaskInput,
  type PollCloudTaskOutcome,
} from './cloud/watcher.js';
export {
  remoteApproveLowRiskCloudAction,
  sendCloudFollowUpPrompt,
  type RemoteApproveLowRiskResult,
} from './cloud/remote-actions.js';
export {
  classifyBrowserPollError,
  extractApprovalRequestFromSnapshot,
  hashSnapshotDigest,
  normalizeSnapshotForDigest,
} from './cloud/watcher-snapshot.js';
export {
  DEFAULT_ACTIVE_POLL_INTERVAL_MS,
  DEFAULT_BACKOFF_POLL_INTERVAL_MS,
  DEFAULT_NO_CHANGE_BACKOFF_THRESHOLD,
  DEFAULT_REFRESH_COOLDOWN_MS,
  DEFAULT_STALLED_FROZEN_MS,
  DEFAULT_STALLED_WITH_STOP_MS,
  DEFAULT_TASK_STAGGER_MS,
  DEFAULT_TASK_TIMEOUT_MS,
  createBranchWaveScheduler,
  type BranchWaveScheduler,
  type BranchWaveSchedulerOptions,
} from './scheduler/scheduler.js';
export {
  addWaveTimelineNoteEvent,
  formatWaveAcceptanceMarkdown,
  listWaveTimelineEvents,
  recordSimpleWaveEvent,
  recordWaveEvent,
} from './wave/timeline.js';
export {
  buildCoordinatorDraftText,
  openWaveCoordinatorSession,
  type CoordinatorSessionAdapter,
  type OpenCoordinatorSessionDeps,
} from './wave/coordinator-session.js';
export {
  createWaveParentSyncCoordinator,
  type WaveParentSyncCoordinatorDeps,
} from './parent-sync/coordinator.js';
export { computeParentSyncStatus } from './parent-sync/status.js';
export { createLocalWorktreeExecutor } from './local/executor.js';
export { createLocalLaunchOps } from './local/launch.js';
export type {
  LocalLaunchOpsDeps,
  LocalWorktreeExecutor,
  LocalWorktreeProvisionInput,
  LocalWorktreeProvisionResult,
} from './local/types.js';
export {
  DEFAULT_DESIGN_DOC_WATCH_DEBOUNCE_MS,
  createDesignDocWatcher,
  type DesignDocWatcher,
  type DesignDocWatcherOptions,
  type WatchWaveDesignDocInput,
} from './design-doc/watcher.js';
