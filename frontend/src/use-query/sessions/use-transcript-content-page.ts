/**
 * @file 读取经会话授权的正文分片。
 * @implementation 校验范围、目标与偏移，丢弃取消后的响应。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { api } from '@/api/client';
import type { TranscriptScope } from '@shared/sessions/performance/identity';
import { transcriptContentPageSchema } from '@shared/sessions/performance/reads';
import type { TranscriptContentReference } from './transcript-receipt-binding';
import {
  checkScope,
  generationQuery,
  transcriptPath,
  transcriptReceiptChanged,
} from './transcript-receipt-http';

export async function fetchTranscriptContentPage(
  scope: TranscriptScope,
  reference: TranscriptContentReference,
  offset: number,
  signal: AbortSignal,
) {
  const query = generationQuery(scope, reference.revision);
  query.set('offset', String(offset));
  const page = await api(
    transcriptPath(scope, `content/${encodeURIComponent(reference.contentId)}`, query),
    { signal, schema: transcriptContentPageSchema },
  );
  signal.throwIfAborted();
  checkScope(scope, page.scope);
  if (
    page.contentId !== reference.contentId ||
    page.revision !== reference.revision ||
    page.utf16Length !== reference.utf16Length ||
    page.offset !== offset ||
    /[\uD800-\uDBFF]$/.test(page.text) ||
    /^[\uDC00-\uDFFF]/.test(page.text)
  )
    throw transcriptReceiptChanged();
  return page;
}
