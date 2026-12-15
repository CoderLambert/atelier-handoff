/**
 * @file 定义统一的四档权限模型及与旧执行器/审批字段的双向归一化。
 * @implementation 收口 readonly / approval / auto_edits / trusted 四档语义，同时保持对旧库 native-v1、project-v1 与 automatic 的兼容解码。
 * @updated 2026-12-06T05:20:00-06:00
 */
import { z } from 'zod';
import { assertNever } from '../errors.js';

export const permissionTiers = ['readonly', 'approval', 'auto_edits', 'trusted'] as const;
export type PermissionTier = (typeof permissionTiers)[number];
export const permissionTierSchema = z.enum(permissionTiers);

export const approvalModes = ['automatic', 'auto_edits'] as const;
export type ApprovalMode = (typeof approvalModes)[number];
export const approvalModeSchema = z.enum(approvalModes);

export const runPermissionModeInputSchema = z
  .object({
    approvalMode: approvalModeSchema.nullable(),
    maxSearchChargeFen: z.int().min(0).max(100_000).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.maxSearchChargeFen !== undefined && value.approvalMode !== 'automatic') {
      ctx.addIssue({
        code: 'custom',
        path: ['maxSearchChargeFen'],
        message: '费用上限适用于本轮全工具自动化。',
      });
    }
  });
export type RunPermissionModeInput = z.infer<typeof runPermissionModeInputSchema>;

export interface ExecutionPermissionFields {
  mode: 'readonly' | 'edit';
  executionPreference: 'native-v1' | 'project-v1';
  approvalMode?: ApprovalMode;
}

export function resolvePermissionTier(input: {
  mode?: 'readonly' | 'edit';
  executor?: 'native-v1' | 'project-v1';
  executionPreference?: 'native-v1' | 'project-v1';
  approvalMode?: ApprovalMode | null;
}): PermissionTier {
  if (
    input.mode === 'edit' &&
    (input.executor === 'native-v1' || input.executionPreference === 'native-v1')
  )
    return 'trusted';
  if (input.mode !== 'edit') return 'readonly';
  if (input.approvalMode === 'auto_edits' || input.approvalMode === 'automatic')
    return 'auto_edits';
  return 'approval';
}

export function permissionTierToExecutionFields(tier: PermissionTier): ExecutionPermissionFields {
  switch (tier) {
    case 'readonly':
      return { mode: 'readonly', executionPreference: 'project-v1', approvalMode: undefined };
    case 'approval':
      return { mode: 'edit', executionPreference: 'project-v1', approvalMode: undefined };
    case 'auto_edits':
      return { mode: 'edit', executionPreference: 'project-v1', approvalMode: 'auto_edits' };
    case 'trusted':
      return { mode: 'edit', executionPreference: 'native-v1', approvalMode: undefined };
    default:
      return assertNever(tier);
  }
}

export function isWriteExecutionMode(
  mode?: 'readonly' | 'edit',
  executor?: 'native-v1' | 'project-v1',
): boolean {
  return mode === 'edit' || executor === 'native-v1';
}
