/**
 * @file 实现 Git 提交文件审阅状态的 Drizzle 仓储。
 * @implementation 在 SQLite v35 git_commit_file_reviews 表上提供按 (project_id, commit_oid) 隔离的查询、幂等更新与重置；未审且无备注的记录自动清理以保持表精简。
 * @updated 2026-12-29T03:42:00-08:00
 */
import { and, asc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  gitCommitFileReviewSchema,
  gitCommitFileReviewUpsertSchema,
  type GitCommitFileReview,
  type GitCommitFileReviewUpsert,
} from '#shared/git/commit-reviews.js';
import { gitOid } from '#shared/git/git-workbench.js';
import { gitCommitFileReviews } from '../schema/git-commit-reviews.js';

function mapFileReviewRow(row: typeof gitCommitFileReviews.$inferSelect): GitCommitFileReview {
  return gitCommitFileReviewSchema.parse({
    projectId: row.projectId,
    commitOid: row.commitOid,
    filePath: row.filePath,
    viewed: row.viewed !== 0,
    note: row.note,
    updatedAt: row.updatedAt,
  });
}

export function createGitCommitReviewsRepository(db: BetterSQLite3Database) {
  return {
    listFilesByCommit(projectId: string, commitOid: string): GitCommitFileReview[] {
      const validatedOid = gitOid.parse(commitOid);
      const rows = db
        .select()
        .from(gitCommitFileReviews)
        .where(
          and(
            eq(gitCommitFileReviews.projectId, projectId),
            eq(gitCommitFileReviews.commitOid, validatedOid),
          ),
        )
        .orderBy(asc(gitCommitFileReviews.filePath))
        .all();
      return rows.map(mapFileReviewRow);
    },

    upsertFileReview(
      projectId: string,
      commitOid: string,
      input: GitCommitFileReviewUpsert,
    ): GitCommitFileReview {
      const validatedOid = gitOid.parse(commitOid);
      const validatedInput = gitCommitFileReviewUpsertSchema.parse(input);
      const existing = db
        .select()
        .from(gitCommitFileReviews)
        .where(
          and(
            eq(gitCommitFileReviews.projectId, projectId),
            eq(gitCommitFileReviews.commitOid, validatedOid),
            eq(gitCommitFileReviews.filePath, validatedInput.filePath),
          ),
        )
        .get();

      const nextNote = validatedInput.note ?? existing?.note ?? '';
      const updatedAt = new Date().toISOString();

      if (!validatedInput.viewed && nextNote.length === 0) {
        db.delete(gitCommitFileReviews)
          .where(
            and(
              eq(gitCommitFileReviews.projectId, projectId),
              eq(gitCommitFileReviews.commitOid, validatedOid),
              eq(gitCommitFileReviews.filePath, validatedInput.filePath),
            ),
          )
          .run();
      } else {
        const viewedInt = validatedInput.viewed ? 1 : 0;
        db.insert(gitCommitFileReviews)
          .values({
            projectId,
            commitOid: validatedOid,
            filePath: validatedInput.filePath,
            viewed: viewedInt,
            note: nextNote,
            updatedAt,
          })
          .onConflictDoUpdate({
            target: [
              gitCommitFileReviews.projectId,
              gitCommitFileReviews.commitOid,
              gitCommitFileReviews.filePath,
            ],
            set: {
              viewed: viewedInt,
              note: nextNote,
              updatedAt,
            },
          })
          .run();
      }

      return gitCommitFileReviewSchema.parse({
        projectId,
        commitOid: validatedOid,
        filePath: validatedInput.filePath,
        viewed: validatedInput.viewed,
        note: nextNote,
        updatedAt,
      });
    },

    clearCommitViewed(projectId: string, commitOid: string): number {
      const validatedOid = gitOid.parse(commitOid);
      const updatedAt = new Date().toISOString();

      // Delete rows without notes; preserve rows that carry notes by resetting viewed = 0.
      const deleted = db
        .delete(gitCommitFileReviews)
        .where(
          and(
            eq(gitCommitFileReviews.projectId, projectId),
            eq(gitCommitFileReviews.commitOid, validatedOid),
            eq(gitCommitFileReviews.note, ''),
          ),
        )
        .run();

      const updated = db
        .update(gitCommitFileReviews)
        .set({ viewed: 0, updatedAt })
        .where(
          and(
            eq(gitCommitFileReviews.projectId, projectId),
            eq(gitCommitFileReviews.commitOid, validatedOid),
            eq(gitCommitFileReviews.viewed, 1),
          ),
        )
        .run();

      return deleted.changes + updated.changes;
    },
  };
}

export type GitCommitReviewsRepository = ReturnType<typeof createGitCommitReviewsRepository>;
