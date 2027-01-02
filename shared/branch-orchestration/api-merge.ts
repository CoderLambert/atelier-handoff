/**
 * @file 定义并行分支编排合并预演、正式合并与回滚操作的 Zod 契约。
 * @implementation 供服务端合并接口与前端波次面板共用，复用 api-wave 中的波次详情与矩阵条目 schema。
 * @updated 2027-01-02T03:23:51+08:00
 */
import { z } from 'zod';
import { logStreamMetaSchema } from '../log-streams/index.js';
import {
  branchWaveDetailSchema,
  mergeMatrixEntrySchema,
  verificationCommandResultSchema,
} from './api-wave.js';

export const dryRunMergeWaveRequestSchema = z.strictObject({
  taskIds: z.array(z.string().trim().min(1)).max(24).optional(),
  remoteName: z.string().trim().min(1).max(128).optional(),
  runIntegrationCommands: z.array(z.string().trim().min(1)).max(8).optional(),
  commandTimeoutMs: z.int().min(1_000).max(600_000).optional(),
});
export type DryRunMergeWaveRequest = z.infer<typeof dryRunMergeWaveRequestSchema>;

export const dryRunMergeWaveResponseSchema = z.looseObject({
  ok: z.boolean(),
  streamId: z.string().optional(),
  parentBranch: z.string(),
  parentHead: z.string(),
  entries: z.array(mergeMatrixEntrySchema),
  integrationResults: z.array(verificationCommandResultSchema),
});
export type DryRunMergeWaveResponse = z.infer<typeof dryRunMergeWaveResponseSchema>;

export const startDryRunMergeWaveResponseSchema = z.looseObject({
  started: z.boolean(),
  streamId: z.string(),
  meta: logStreamMetaSchema,
  detail: branchWaveDetailSchema,
});
export type StartDryRunMergeWaveResponse = z.infer<typeof startDryRunMergeWaveResponseSchema>;

export const mergeWaveRequestSchema = z.strictObject({
  taskIds: z.array(z.string().trim().min(1)).max(24).optional(),
  remoteName: z.string().trim().min(1).max(128).optional(),
  target: z.literal('github-main').optional(),
  allowNonVerified: z.boolean().optional(),
});
export type MergeWaveRequest = z.infer<typeof mergeWaveRequestSchema>;

export const mergeWaveResponseSchema = z.strictObject({
  ok: z.boolean(),
  parentBranch: z.string(),
  checkpointCommit: z.string(),
  headCommit: z.string(),
  prUrl: z.string().url().optional(),
  mergedTaskIds: z.array(z.string()),
  mergeCommits: z.array(
    z.strictObject({
      taskId: z.string(),
      branchName: z.string(),
      mergeCommit: z.string(),
    }),
  ),
  detail: branchWaveDetailSchema,
});
export type MergeWaveResponse = z.infer<typeof mergeWaveResponseSchema>;

export const rollbackWaveMergeRequestSchema = z.strictObject({
  remoteName: z.string().trim().min(1).max(128).optional(),
  strategy: z.enum(['auto', 'revert', 'reset']).optional(),
  confirmReset: z.boolean().optional(),
});
export type RollbackWaveMergeRequest = z.infer<typeof rollbackWaveMergeRequestSchema>;

export const rollbackWaveMergeResponseSchema = z.strictObject({
  strategy: z.enum(['revert', 'reset']),
  previousHead: z.string(),
  currentHead: z.string(),
  revertedCommits: z.array(z.string()),
  detail: branchWaveDetailSchema,
});
export type RollbackWaveMergeResponse = z.infer<typeof rollbackWaveMergeResponseSchema>;
