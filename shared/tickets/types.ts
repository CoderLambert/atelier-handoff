/**
 * @file 定义项目工单看板的共享类型与输入校验契约。
 * @implementation 约束工单状态、阶段流水线、会话引用与创建/更新/打回请求，复用于服务端路由、领域服务与前端查询层。
 * @updated 2026-12-07T06:53:00-06:00
 */
import { z } from 'zod';
import { type PermissionTier } from '../run/permission-tier.js';
import { gitBranchName } from '../git/git-workbench.js';

export const ticketStatuses = [
  'backlog',
  'in_progress',
  'needs_attention',
  'in_review',
  'done',
  'canceled',
] as const;
export const ticketStatusSchema = z.enum(ticketStatuses);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;

export const ticketAttentionKinds = ['gate', 'permission', 'error'] as const;
export const ticketAttentionKindSchema = z.enum(ticketAttentionKinds);
export type TicketAttentionKind = z.infer<typeof ticketAttentionKindSchema>;

export const ticketStageKinds = ['plan', 'implement', 'review', 'fix'] as const;
export const ticketStageKindSchema = z.enum(ticketStageKinds);
export type TicketStageKind = z.infer<typeof ticketStageKindSchema>;

export const ticketStageStatuses = [
  'pending',
  'queued',
  'running',
  'awaiting_gate',
  'awaiting_permission',
  'completed',
  'failed',
  'skipped',
] as const;
export const ticketStageStatusSchema = z.enum(ticketStageStatuses);
export type TicketStageStatus = z.infer<typeof ticketStageStatusSchema>;

export const ticketSessionRoles = ['primary', 'retry'] as const;
export const ticketSessionRoleSchema = z.enum(ticketSessionRoles);
export type TicketSessionRole = z.infer<typeof ticketSessionRoleSchema>;

export interface TicketSessionRef {
  ticketId: string;
  stageId: string;
  sessionId: string;
  projectId: string;
  worktreeId: string | null;
  role: TicketSessionRole;
  createdAt: string;
}

export interface TicketStage {
  id: string;
  ticketId: string;
  seq: number;
  kind: TicketStageKind;
  label: string;
  status: TicketStageStatus;
  permissionTier: PermissionTier;
  summary: string | null;
  feedback: string | null;
  sessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Ticket {
  id: string;
  seq: number;
  code: string;
  title: string;
  description: string;
  projectId: string;
  baseBranch: string;
  branch: string;
  useWorktree: boolean;
  worktreeId: string | null;
  worktreeCleaned: boolean;
  status: TicketStatus;
  attentionKind: TicketAttentionKind | null;
  skipPlan: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface TicketDetail extends Ticket {
  stages: TicketStage[];
  sessionRefs: TicketSessionRef[];
}

export const createTicketInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10000).default(''),
  projectId: z.uuid(),
  baseBranch: gitBranchName.default('main'),
  branch: gitBranchName.optional(),
  skipPlan: z.boolean().default(false),
  useWorktree: z.boolean().default(true),
  autoStart: z.boolean().default(false),
});
export type CreateTicketInput = z.infer<typeof createTicketInputSchema>;

export const updateTicketInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(10000).optional(),
  baseBranch: gitBranchName.optional(),
  branch: gitBranchName.optional(),
  skipPlan: z.boolean().optional(),
  useWorktree: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});
export type UpdateTicketInput = z.infer<typeof updateTicketInputSchema>;

export const startTicketInputSchema = z.strictObject({
  skipPlan: z.boolean().optional(),
  baseBranch: gitBranchName.optional(),
  branch: gitBranchName.optional(),
  useWorktree: z.boolean().optional(),
});
export type StartTicketInput = z.infer<typeof startTicketInputSchema>;

export const ticketFixInputSchema = z.strictObject({
  feedback: z.string().trim().min(1).max(5000),
});
export type TicketFixInput = z.infer<typeof ticketFixInputSchema>;

export function formatTicketCode(seq: number): string {
  return `T-${String(seq).padStart(3, '0')}`;
}

export function defaultTicketBranch(seq: number): string {
  return `ticket/${formatTicketCode(seq).toLowerCase()}`;
}
