/**
 * @file 定义并行分支编排任务验证与设计文档差异下发的 Zod 契约。
 * @implementation 供服务端验证接口与前端分支编排工作台共用，复用 api-wave 中的波次详情与命令结果 schema。
 * @updated 2026-12-27T04:01:00-06:00
 */
import { z } from 'zod';
import { logStreamMetaSchema } from '../log-streams/index.js';
import { branchTaskCardSchema, branchTaskStatusSchema } from './types.js';
import { branchWaveDetailSchema, verificationCommandResultSchema } from './api-wave.js';

export const verifyBranchTaskRequestSchema = z.strictObject({
  remoteName: z.string().trim().min(1).max(128).optional(),
  fetchRemote: z.boolean().optional(),
  commandTimeoutMs: z.int().min(1_000).max(600_000).optional(),
  autoFeedbackOnFailure: z.boolean().optional(),
});
export type VerifyBranchTaskRequest = z.infer<typeof verifyBranchTaskRequestSchema>;

export const verifyBranchTaskResponseSchema = z.looseObject({
  ok: z.boolean(),
  streamId: z.string().optional(),
  task: branchTaskCardSchema,
  detail: branchWaveDetailSchema,
  headCommit: z.string(),
  changedFiles: z.array(z.string()),
  outOfScopeFiles: z.array(z.string()),
  lockfileChanged: z.boolean(),
  commandResults: z.array(verificationCommandResultSchema),
  feedbackSent: z.boolean().optional(),
  feedbackError: z.string().optional(),
});
export type VerifyBranchTaskResponse = z.infer<typeof verifyBranchTaskResponseSchema>;

export const startVerifyBranchTaskResponseSchema = z.looseObject({
  started: z.boolean(),
  streamId: z.string(),
  meta: logStreamMetaSchema,
  detail: branchWaveDetailSchema,
});
export type StartVerifyBranchTaskResponse = z.infer<typeof startVerifyBranchTaskResponseSchema>;

export const designDocDiffDraftSchema = z.strictObject({
  taskId: z.string(),
  branchName: z.string(),
  title: z.string(),
  matchedReasons: z.array(z.string()),
  suggestedPrompt: z.string().max(32_000),
  currentTurnCount: z.int().nonnegative(),
  currentMaxTurns: z.int().min(1).max(20),
});
export type DesignDocDiffDraft = z.infer<typeof designDocDiffDraftSchema>;

export const planDesignDocDiffRequestSchema = z.strictObject({
  designDocPath: z.string().trim().min(1).max(1_024).optional(),
});
export type PlanDesignDocDiffRequest = z.infer<typeof planDesignDocDiffRequestSchema>;

export const planDesignDocDiffResponseSchema = z.strictObject({
  designDocPath: z.string(),
  baseCommit: z.string(),
  hasChanges: z.boolean(),
  diffSummary: z.string(),
  diffExcerpt: z.string(),
  drafts: z.array(designDocDiffDraftSchema),
});
export type PlanDesignDocDiffResponse = z.infer<typeof planDesignDocDiffResponseSchema>;

export const dispatchDesignDocDeltaItemSchema = z.strictObject({
  taskId: z.string().trim().min(1).max(128),
  promptText: z.string().trim().min(1).max(32_000),
});
export type DispatchDesignDocDeltaItem = z.infer<typeof dispatchDesignDocDeltaItemSchema>;

export const dispatchDesignDocDeltaRequestSchema = z.strictObject({
  items: z.array(dispatchDesignDocDeltaItemSchema).min(1).max(24),
  extendMaxTurns: z.boolean().default(true),
});
export type DispatchDesignDocDeltaRequest = z.infer<typeof dispatchDesignDocDeltaRequestSchema>;

export const dispatchDesignDocDeltaResultItemSchema = z.strictObject({
  taskId: z.string(),
  ok: z.boolean(),
  status: branchTaskStatusSchema,
  turnCount: z.int().nonnegative().optional(),
  maxTurns: z.int().min(1).max(20).optional(),
  error: z.string().optional(),
});
export type DispatchDesignDocDeltaResultItem = z.infer<
  typeof dispatchDesignDocDeltaResultItemSchema
>;

export const dispatchDesignDocDeltaResponseSchema = z.strictObject({
  results: z.array(dispatchDesignDocDeltaResultItemSchema),
  detail: branchWaveDetailSchema,
});
export type DispatchDesignDocDeltaResponse = z.infer<typeof dispatchDesignDocDeltaResponseSchema>;
