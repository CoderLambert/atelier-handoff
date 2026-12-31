/**
 * @file 打开原任务前复验历史消息的归属、授权和版本。
 * @implementation 显式提交消息标识和摘要，透传取消信号，不自动重发或长期缓存。
 * @updated 2027-01-01T02:24:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { historySourceSchema, type HistorySource } from '@shared/memory/history';
import { api } from '@/api/client';
import { historyVerifiedResponseSchema } from '@/api/memory-history';

export function useVerifyHistorySource(projectId: string) {
  return useMutation({
    mutationFn: ({ request, signal }: { request: HistorySource; signal: AbortSignal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-history/source`, {
        method: 'POST',
        body: historySourceSchema.parse(request),
        signal,
        schema: historyVerifiedResponseSchema,
      }),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  });
}
