/**
 * @file 计算波次活跃子分支相对父分支 HEAD 的同步滞后状态。
 * @implementation 读取父分支本地 HEAD，并通过 git merge-base --is-ancestor 逐一判定未合入/未关闭子分支是否已包含父分支最新提交，返回待同步任务 ID 列表。
 * @updated 2026-12-26T15:25:00+08:00
 */
import type {
  BranchTaskCard,
  OrchestrationWave,
  ParentSyncStatus,
} from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/index.js';
import { isAncestor } from './git-ops.js';

export async function computeParentSyncStatus(
  repoPath: string,
  wave: OrchestrationWave,
  tasks: readonly BranchTaskCard[],
): Promise<ParentSyncStatus | null> {
  try {
    const git = await LocalGit.open(repoPath);
    const parentHead = await git.oid(`refs/heads/${wave.parentBranch}`);
    if (!parentHead) return null;

    const outdatedTaskIds: string[] = [];
    for (const task of tasks) {
      if (task.status === 'merged' || task.status === 'closed') continue;
      const candidateCommit = task.gitState?.latestCommit ?? task.baseCommit;
      if (!candidateCommit) continue;
      if (candidateCommit === parentHead) continue;
      const upToDate = await isAncestor(git, parentHead, candidateCommit).catch(() => false);
      if (!upToDate) {
        outdatedTaskIds.push(task.id);
      }
    }

    return {
      parentHead,
      outdatedTaskIds,
    };
  } catch {
    return null;
  }
}
