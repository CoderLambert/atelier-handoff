/**
 * @file 提供 Git 提交文件审阅状态的领域服务封装。
 * @implementation 通过显式仓储端口隔离 server/http 与 server/db，向传输层暴露稳定的 listFiles / upsertFile / clearViewed 用例入口。
 * @updated 2026-12-29T04:49:00-08:00
 */
import type { GitCommitFileReview, GitCommitFileReviewUpsert } from '#shared/git/commit-reviews.js';

export interface GitCommitReviewsStore {
  listFilesByCommit(projectId: string, commitOid: string): GitCommitFileReview[];
  upsertFileReview(
    projectId: string,
    commitOid: string,
    input: GitCommitFileReviewUpsert,
  ): GitCommitFileReview;
  clearCommitViewed(projectId: string, commitOid: string): number;
}

export interface GitCommitReviewsService {
  listFiles(projectId: string, commitOid: string): GitCommitFileReview[];
  upsertFile(
    projectId: string,
    commitOid: string,
    input: GitCommitFileReviewUpsert,
  ): GitCommitFileReview;
  clearViewed(projectId: string, commitOid: string): number;
}

export function createGitCommitReviewsService(
  repo: GitCommitReviewsStore,
): GitCommitReviewsService {
  return {
    listFiles: (projectId, commitOid) => repo.listFilesByCommit(projectId, commitOid),
    upsertFile: (projectId, commitOid, input) => repo.upsertFileReview(projectId, commitOid, input),
    clearViewed: (projectId, commitOid) => repo.clearCommitViewed(projectId, commitOid),
  };
}
