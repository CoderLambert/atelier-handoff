/**
 * @file 提交用户本次指定的历史检索。
 * @implementation 仅按需取回一批，透传取消信号，禁用重试、断线补发和长期缓存。
 * @updated 2027-01-01T02:24:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { historyQuerySchema, type HistoryQuery } from '@shared/memory/history';
import { api } from '@/api/client';
import { historyResponseSchema } from '@/api/memory-history';

export function useMemoryHistory(projectId: string) {
  return useMutation({
    mutationFn: ({ request, signal }: { request: HistoryQuery; signal: AbortSignal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-history`, {
        method: 'POST',
        body: historyQuerySchema.parse(request),
        signal,
        schema: historyResponseSchema,
      }),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  });
}
