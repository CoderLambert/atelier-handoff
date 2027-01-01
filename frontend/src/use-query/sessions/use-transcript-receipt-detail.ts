/**
 * @file 读取经会话授权的工具回执索引。
 * @implementation 校验作用域、工具身份和审批版本。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { api } from '@/api/client';
import { transcriptToolDetailSchema } from '@shared/sessions/performance/reads';
import type {
  TranscriptPermissionBinding,
  TranscriptToolBinding,
} from './transcript-receipt-binding';
import { checkScope, transcriptPath, transcriptReceiptChanged } from './transcript-receipt-http';

export async function fetchTranscriptReceipt(
  { scope, entry }: TranscriptToolBinding | TranscriptPermissionBinding,
  signal: AbortSignal,
) {
  const query = new URLSearchParams();
  if (entry.kind === 'permission') query.set('permissionId', entry.permissionId);
  const detail = await api(
    transcriptPath(scope, `tool-calls/${encodeURIComponent(entry.toolCallId)}`, query),
    { signal, schema: transcriptToolDetailSchema },
  );
  signal.throwIfAborted();
  checkScope(scope, detail.scope);
  if (
    detail.toolCallId !== entry.toolCallId ||
    (entry.kind === 'tool' && (detail.revision !== entry.revision || detail.permission)) ||
    (entry.kind === 'permission' &&
      (detail.permission?.id !== entry.permissionId ||
        detail.permission.decisionVersion !== entry.decisionVersion))
  )
    throw transcriptReceiptChanged();
  return detail;
}
