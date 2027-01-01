/**
 * @file 读取已授权的工具图片和日志。
 * @implementation 请求绑定工具修订，避免取消后交付二进制结果。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { apiRawResponse } from '@/api/client';
import type { TranscriptToolBinding } from './transcript-receipt-binding';
import {
  generationQuery,
  transcriptPath,
  transcriptReceiptChanged,
} from './transcript-receipt-http';

export async function fetchTranscriptReceiptMedia(
  { scope, entry }: TranscriptToolBinding,
  view: 'image' | 'bash-log',
  signal: AbortSignal,
) {
  const query = generationQuery(scope, entry.revision);
  query.set('view', view);
  const response = await apiRawResponse(
    transcriptPath(scope, `tool-calls/${encodeURIComponent(entry.toolCallId)}/media`, query),
    { signal },
  );
  const blob = await response.blob();
  signal.throwIfAborted();
  if (view === 'image' && !blob.type.startsWith('image/')) throw transcriptReceiptChanged();
  return blob;
}
