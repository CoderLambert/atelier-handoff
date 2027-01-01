/**
 * @file 在会话查询边界读取时间线与历史页。
 * @implementation 使用共享 Schema 校验响应并透传查询取消信号。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { api } from '@/api/client';
import { transcriptPageSchema } from '@shared/sessions/performance/reads';

export function readTranscriptPage(path: string, params: URLSearchParams, signal: AbortSignal) {
  return api(path + (params.size ? '?' + params : ''), { signal, schema: transcriptPageSchema });
}
