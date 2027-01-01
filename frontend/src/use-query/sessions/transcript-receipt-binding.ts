/**
 * @file 为工具与审批记录附加摘要身份。
 * @implementation 使用对象引用保存已授权的范围及修订。
 * @updated 2027-01-01T14:00:00+08:00
 */
import type { TranscriptScope } from '@shared/sessions/performance/identity';
import type { TranscriptEntry, TranscriptText } from '@shared/sessions/performance/projection';
import type { Permission, ToolCall } from '@shared/types';
import { receiptEpoch } from './transcript-receipt-cache';

type ToolEntry = Extract<TranscriptEntry, { kind: 'tool' }>;
type PermissionEntry = Extract<TranscriptEntry, { kind: 'permission' }>;
export type TranscriptContentReference = Extract<TranscriptText, { format: 'reference' }>;

const tools = new WeakMap<ToolCall, { scope: TranscriptScope; entry: ToolEntry; epoch: number }>();
const permissions = new WeakMap<
  Permission,
  { scope: TranscriptScope; entry: PermissionEntry; epoch: number }
>();

export function bindTranscriptTool(tool: ToolCall, scope: TranscriptScope, entry: ToolEntry) {
  tools.set(tool, { scope, entry, epoch: receiptEpoch(scope, entry.toolCallId) });
  return tool;
}

export function bindTranscriptPermission(
  permission: Permission,
  scope: TranscriptScope,
  entry: PermissionEntry,
) {
  permissions.set(permission, { scope, entry, epoch: receiptEpoch(scope, entry.toolCallId) });
  return permission;
}

export const transcriptToolBinding = (tool: ToolCall) => tools.get(tool);
export const transcriptPermissionBinding = (permission: Permission) => permissions.get(permission);
export type TranscriptToolBinding = NonNullable<ReturnType<typeof transcriptToolBinding>>;
export type TranscriptPermissionBinding = NonNullable<
  ReturnType<typeof transcriptPermissionBinding>
>;
