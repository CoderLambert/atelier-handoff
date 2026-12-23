/**
 * @file 定义并行分支编排服务与 HTTP 接口的请求与响应 Zod 契约。
 * @implementation 供服务端 HTTP 路由、服务层与前端 typed API client 共用，保证波次创建、任务编辑、Preflight 校验与云端批量发射的类型一致。
 * @updated 2026-12-23T01:35:00+08:00
 */
import { z } from 'zod';
import {
  branchTaskCardSchema,
  branchTaskStatusSchema,
  cloudBindingSchema,
  executorKindSchema,
  gitPreflightResultSchema,
  localBindingSchema,
  orchestrationWaveSchema,
  orchestrationWaveStatusSchema,
  pathConflictSchema,
} from './types.js';
import { cloudSessionLaunchResultItemSchema } from '../desktop/cloud-sessions.js';

export const createBranchTaskInputSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  ticketId: z.string().trim().min(1).max(128).nullable().optional(),
  title: z.string().trim().min(1).max(240),
  branchName: z.string().trim().min(1).max(255),
  executor: executorKindSchema,
  exclusivePaths: z.array(z.string().trim().min(1)).default([]),
  sharedAppendPaths: z.array(z.string().trim().min(1)).default([]),
  verificationCommands: z.array(z.string().trim().min(1)).default([]),
  promptText: z.string().max(32_000).default(''),
  dependsOnTaskIds: z.array(z.string().trim().min(1)).default([]),
  localBinding: localBindingSchema.nullable().optional(),
  cloudBinding: cloudBindingSchema.nullable().optional(),
});
export type CreateBranchTaskInput = z.infer<typeof createBranchTaskInputSchema>;

export const createWaveRequestSchema = z.strictObject({
  projectId: z.string().trim().min(1),
  title: z.string().trim().min(1).max(240),
  parentBranch: z.string().trim().min(1).max(255),
  designDocPath: z.string().trim().min(1).max(1_024).nullable().optional(),
  tasks: z.array(createBranchTaskInputSchema).max(24).default([]),
});
export type CreateWaveRequest = z.infer<typeof createWaveRequestSchema>;

export const updateWaveStatusRequestSchema = z.strictObject({
  status: orchestrationWaveStatusSchema,
  checkpointCommit: z.string().trim().min(7).max(64).nullable().optional(),
});
export type UpdateWaveStatusRequest = z.infer<typeof updateWaveStatusRequestSchema>;

export const updateTaskStatusRequestSchema = z.strictObject({
  status: branchTaskStatusSchema,
});
export type UpdateTaskStatusRequest = z.infer<typeof updateTaskStatusRequestSchema>;

export const launchWaveCloudTasksRequestSchema = z.strictObject({
  providerId: z.string().trim().min(1).default('gemini-web'),
  sessionKind: z.enum(['task', 'chat']).default('task'),
  mode: z.enum(['prefill', 'auto-send']).default('prefill'),
  staggerMs: z.int().min(0).max(15_000).default(2_000),
  taskIds: z.array(z.string().trim().min(1)).max(16).optional(),
});
export type LaunchWaveCloudTasksRequest = z.infer<typeof launchWaveCloudTasksRequestSchema>;

export const branchWaveDetailSchema = z.strictObject({
  wave: orchestrationWaveSchema,
  tasks: z.array(branchTaskCardSchema),
  conflicts: z.array(pathConflictSchema),
});
export type BranchWaveDetail = z.infer<typeof branchWaveDetailSchema>;

export const branchWaveListResponseSchema = z.strictObject({
  waves: z.array(orchestrationWaveSchema),
});
export type BranchWaveListResponse = z.infer<typeof branchWaveListResponseSchema>;

export const launchWaveCloudTasksResponseSchema = z.strictObject({
  preflight: gitPreflightResultSchema,
  results: z.array(cloudSessionLaunchResultItemSchema),
  detail: branchWaveDetailSchema,
});
export type LaunchWaveCloudTasksResponse = z.infer<typeof launchWaveCloudTasksResponseSchema>;
