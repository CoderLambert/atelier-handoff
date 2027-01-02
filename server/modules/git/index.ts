/**
 * @file git 领域模块根出口。
 * @implementation 按领域导出 Git 工作树读写、文件文本与图片版本读取、历史和提交计划入口。
 * @updated 2027-01-02T03:23:51+08:00
 */
export {
  assertIdleGit,
  DevelopmentWorktrees,
  directoriesOverlap,
  pathExists,
  type TerminalWorkspaceReservation,
} from './development-worktrees.js';
export { fileIdentity, gitError, gitText, LocalGit } from './git-cli.js';
export {
  worktreeOperation,
  worktreeRecord,
  type WorktreeOperation,
  type WorktreeRecord,
  type WorktreeRepository,
} from './worktree/repository.js';
export {
  commitAnalysisCandidates,
  commitAnalysisLimits,
  CommitAnalysisSessions,
  type CommitAnalysisOutput,
  type CommitAnalysisScope,
} from './commit-analysis-sessions.js';
export { prepareCommitPlanDraft, type CommitPlanDraftDependencies } from './commit-plan/draft.js';
export {
  executeWorktreeCommitPlan,
  listPendingCommitPlans,
  previewWorktreeCommitPlan,
  resolveWorktreeCommitPlan,
  type CommitPlanStore,
} from './commit-plan/operations.js';
export { readGitFileImage } from './git-file-image.js';
export { readGitFileContent } from './git-file-content.js';
export {
  applyMergedBranchFlags,
  diffLayer,
  gitDiffDisplayOptions,
  gitLogRecordFormat,
  listGitWorktrees,
  parseGitLogRecords,
  parseUpstreamTrack,
  readableDiff,
  readCommitDiff,
  readFileDiff,
  readGitHistory,
  readGitOverview,
  readGitStatus,
  readMergedLocalBranches,
  readMergedLocalBranchInfo,
  resolveSinceArgument,
  type ListedWorktree,
  type MergedLocalBranchInfo,
} from './git-reader.js';
export { commitStagedChanges, readCommitSummary, readStagedChanges } from './staged-commit.js';
export {
  commitWorktreeIndex,
  discardWorktreeFiles,
  draftWorktreeCommit,
  applyWorktreeHunk,
  resolveWorktreeConflict,
  updateWorktreeIndex,
} from './worktree/writes.js';
export { readWorktreeRootSettings, updateWorktreeRootSettings } from './worktree/managed-root.js';
export { WorktreeLeaseManager, type ActiveWorktreeLease } from './worktree/lease-manager.js';
export {
  clearGitBlameCache,
  parseGitBlamePorcelain,
  parseGitBlamePorcelainWindow,
  readGitFileBlame,
  readGitLineBlame,
  resolveHeadFast,
  type GitLineBlame,
} from './git-blame.js';
export { createPluginHostGitAdapter } from './plugin-host/git-adapter.js';
export { watchGitChanges, type GitChangesWatchHandlers } from './git-changes-watcher.js';
export {
  parseRawNumstatZ,
  readCommitDetailSummary,
  readCommitFileDiff,
  type ParsedCommitFileRecord,
} from './git-commit-summary.js';
export {
  createGitCommitReviewsService,
  type GitCommitReviewsService,
  type GitCommitReviewsStore,
} from './commit-reviews.js';
export { applyGitHunk, buildUnifiedHunkPatch } from './git-hunk-ops.js';
export {
  readGitCompareCommits,
  readGitCompareFilePair,
  readGitCompareSummary,
} from './git-compare.js';
export { writeGitConflictResolution } from './git-conflict-write.js';
export { readGitFileHistory } from './git-file-history.js';
export {
  createGitPr,
  readGitPrStatus,
  summarizePrChecks,
  defaultGhCliRunner,
  type GhCliRunner,
} from './github-pr.js';
export { createGitTag, deleteGitTag, listGitTags, readGitGraphHistory } from './git-tags.js';
export { parseCommitDecorations } from './git-log-graph-format.js';
export {
  buildComparePreReview,
  compareAiReviewChecklistCategory,
  compareAiReviewChecklistItem,
  compareAiReviewChecklistSeverity,
  compareAiReviewRequest,
  compareAiReviewResponse,
  MAX_COMPARE_PROMPT_CONTEXT_CHARS,
  type CompareAiReviewChecklistItem,
  type CompareAiReviewRequest,
  type CompareAiReviewResponse,
} from './compare-ai-review.js';
