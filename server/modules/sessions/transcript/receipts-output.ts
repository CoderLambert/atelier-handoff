/**
 * @file 读取经过会话授权的工具输出及审批文本。
 * @implementation 只从固定字段提取文本，归档与日志沿用原生文件库。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { Permission, ToolCall } from '#shared/run/types.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import type { TranscriptPermissionTextField } from './content-projection.js';
import { transcriptTargetUnavailable } from './receipts-access.js';

export type TranscriptReceiptFiles = Pick<FileRecords, 'toolOutput'>;

export function permissionEvidence(
  permission: Permission,
  field: TranscriptPermissionTextField,
): string | undefined {
  switch (field) {
    case 'command':
      return permission.command ?? undefined;
    case 'permission-before':
      return permission.before ?? undefined;
    case 'permission-after':
      return permission.after ?? undefined;
    case 'permission-diff':
      return permission.diff;
    case 'permission-reason':
      return [permission.reason, permission.resolutionReason].filter(Boolean).join('\n');
  }
}

export async function readTranscriptOutput(
  files: TranscriptReceiptFiles,
  tool: ToolCall,
  display: boolean,
  recheck: () => void,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  let output: string;
  try {
    output = await files.toolOutput(tool.id, display, signal);
  } catch (error) {
    signal?.throwIfAborted();
    recheck();
    if (error instanceof AppError && error.status === 404) throw transcriptTargetUnavailable();
    throw error;
  }
  signal?.throwIfAborted();
  recheck();
  return output;
}
