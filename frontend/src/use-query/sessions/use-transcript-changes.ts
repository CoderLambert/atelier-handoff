/**
 * @file 在会话查询边界读取连续会话增量。
 * @implementation 使用共享 Schema 校验响应并透传查询取消信号。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { api } from '@/api/client';
import { transcriptChangesSchema } from '@shared/sessions/performance/change-feed';

export function readTranscriptChanges(path: string, params: URLSearchParams, signal: AbortSignal) {
  return api(path + '/changes?' + params, { signal, schema: transcriptChangesSchema });
}
