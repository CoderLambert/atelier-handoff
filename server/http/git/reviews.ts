/**
 * @file 提供项目 Git 提交审阅持久化记录（已审文件状态）的 HTTP REST 路由处理。
 * @implementation 支持 GET 查询、PUT 幂等更新与 DELETE 清空单个提交的文件审阅记录，无需触发 Git 子进程。
 * @updated 2026-12-29T03:45:00-08:00
 */
import {
  gitCommitFileReviewUpsertSchema,
  gitCommitReviewClearResponseSchema,
  gitCommitReviewStateResponseSchema,
} from '#shared/git/commit-reviews.js';
import { gitOid } from '#shared/git/git-workbench.js';
import type { Project } from '#shared/types.js';
import type { GitCommitReviewsRepository } from '#server/db/repositories/git-commit-reviews.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteRequest } from '../types.js';

export function handleGitCommitReviews(
  reviews: GitCommitReviewsRepository,
  request: RouteRequest,
  project: Project,
  rawCommitOid: string,
): boolean | Promise<boolean> {
  const { method, req, res } = request;
  const commitOid = gitOid.parse(rawCommitOid);

  if (method === 'GET') {
    const files = reviews.listFilesByCommit(project.id, commitOid);
    return json(
      res,
      gitCommitReviewStateResponseSchema.parse({
        commitOid,
        files,
      }),
    );
  }

  if (method === 'PUT') {
    return (async () => {
      const payload = gitCommitFileReviewUpsertSchema.parse(await body(req));
      const record = reviews.upsertFileReview(project.id, commitOid, payload);
      return json(res, { file: record });
    })();
  }

  if (method === 'DELETE') {
    const cleared = reviews.clearCommitViewed(project.id, commitOid);
    return json(
      res,
      gitCommitReviewClearResponseSchema.parse({
        commitOid,
        cleared,
      }),
    );
  }

  return false;
}
