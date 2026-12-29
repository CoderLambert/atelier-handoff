/**
 * @file 定义 Git 提交审阅持久化记录（已审文件状态与预留评论结构）的跨端共享 Zod 契约。
 * @implementation 供 SQLite v35 仓储、Git REST 路由与前端 TanStack Query 共用，确保请求体与响应结构严格一致。
 * @updated 2026-12-29T03:42:00-08:00
 */
import { z } from 'zod';
import { gitOid } from './git-workbench.js';

export const gitCommitReviewFilePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .refine((value) => !value.includes('\0'), 'File path must not contain null bytes');

export const gitCommitFileReviewSchema = z.strictObject({
  projectId: z.string().min(1),
  commitOid: gitOid,
  filePath: gitCommitReviewFilePathSchema,
  viewed: z.boolean(),
  note: z.string().max(4000),
  updatedAt: z.string().min(1),
});

export type GitCommitFileReview = z.infer<typeof gitCommitFileReviewSchema>;

export const gitCommitFileReviewUpsertSchema = z.strictObject({
  filePath: gitCommitReviewFilePathSchema,
  viewed: z.boolean(),
  note: z.string().max(4000).optional(),
});

export type GitCommitFileReviewUpsert = z.infer<typeof gitCommitFileReviewUpsertSchema>;

export const gitCommitReviewCommentStatusSchema = z.enum(['open', 'resolved']);
export type GitCommitReviewCommentStatus = z.infer<typeof gitCommitReviewCommentStatusSchema>;

export const gitCommitReviewCommentSideSchema = z.enum(['old', 'new']);
export type GitCommitReviewCommentSide = z.infer<typeof gitCommitReviewCommentSideSchema>;

export const gitCommitReviewCommentSchema = z.strictObject({
  id: z.string().min(1),
  projectId: z.string().min(1),
  commitOid: gitOid,
  filePath: z.string().max(1024),
  lineSide: gitCommitReviewCommentSideSchema.nullable(),
  lineNumber: z.number().int().min(1).nullable(),
  body: z.string().trim().min(1).max(8000),
  status: gitCommitReviewCommentStatusSchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type GitCommitReviewComment = z.infer<typeof gitCommitReviewCommentSchema>;

export const gitCommitReviewStateResponseSchema = z.strictObject({
  commitOid: gitOid,
  files: z.array(gitCommitFileReviewSchema),
});

export type GitCommitReviewStateResponse = z.infer<typeof gitCommitReviewStateResponseSchema>;

export const gitCommitReviewClearResponseSchema = z.strictObject({
  commitOid: gitOid,
  cleared: z.number().int().min(0),
});

export type GitCommitReviewClearResponse = z.infer<typeof gitCommitReviewClearResponseSchema>;
