/**
 * @file 管理工作树文件变更和单提交用例。
 * @implementation 在已授权检出上读取暂存或含未暂存草稿和可选模型建议；工作区修改、暂存和提交使用同一排他写入边界。
 * @updated 2026-12-02T01:41:00+08:00
 */
import type { z } from 'zod';
import type {
  gitCommitDraftRequest,
  GitCommitRequest,
  GitFileDiscardRequest,
  GitFileIndexRequest,
  GitConflictWriteRequest,
  GitHunkApplyRequest,
} from '#shared/git/git-workbench.js';
import type { Project } from '#shared/types.js';
import { resolveEffectiveModelRoute } from '#server/modules/providers/index.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import { suggestCommitMessage } from '../commit-suggestion.js';
import type { DevelopmentWorktrees } from '../development-worktrees.js';
import { discardGitFiles } from '../git-file-discard.js';
import { updateGitFileIndex } from '../git-file-index.js';
import { writeGitConflictResolution } from '../git-conflict-write.js';
import { applyGitHunk } from '../git-hunk-ops.js';
import { commitStagedChanges, readStagedChanges } from '../staged-commit.js';

export async function draftWorktreeCommit(
  worktrees: Pick<DevelopmentWorktrees, 'checkout'>,
  gateway: Pick<GatewayService, 'effectiveConfig' | 'magpie'>,
  project: Project,
  id: string,
  input: z.output<typeof gitCommitDraftRequest>,
  signal: AbortSignal,
) {
  const { git } = await worktrees.checkout(project, id, signal);
  const { draft, patch } = await readStagedChanges(
    git,
    input.generate,
    signal,
    input.includeUnstaged,
  );
  const defaults = gateway.effectiveConfig();
  const resolved = resolveEffectiveModelRoute(defaults, { magpieOrigin: gateway.magpie });
  const config = resolved.ok ? resolved.config : undefined;
  if (config && input.generate)
    draft.suggestion = await suggestCommitMessage(config, input.locale, draft, patch, signal);
  return draft;
}

export function discardWorktreeFiles(
  worktrees: Pick<DevelopmentWorktrees, 'writeCheckout'>,
  project: Project,
  id: string,
  input: GitFileDiscardRequest,
) {
  return worktrees.writeCheckout(project, id, (git) => discardGitFiles(git, input));
}

export function updateWorktreeIndex(
  worktrees: Pick<DevelopmentWorktrees, 'writeCheckout'>,
  project: Project,
  id: string,
  input: GitFileIndexRequest,
) {
  return worktrees.writeCheckout(project, id, (git) => updateGitFileIndex(git, input));
}

export function commitWorktreeIndex(
  worktrees: Pick<DevelopmentWorktrees, 'writeCheckout'>,
  project: Project,
  id: string,
  input: GitCommitRequest,
) {
  return worktrees.writeCheckout(project, id, (git) => commitStagedChanges(git, input));
}

export function applyWorktreeHunk(
  worktrees: Pick<DevelopmentWorktrees, 'writeCheckout'>,
  project: Project,
  id: string,
  input: GitHunkApplyRequest,
) {
  return worktrees.writeCheckout(project, id, (git) => applyGitHunk(git, input));
}

export function resolveWorktreeConflict(
  worktrees: Pick<DevelopmentWorktrees, 'writeCheckout'>,
  project: Project,
  id: string,
  input: GitConflictWriteRequest,
) {
  return worktrees.writeCheckout(project, id, (git) => writeGitConflictResolution(git, input));
}
