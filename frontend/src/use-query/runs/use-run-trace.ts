/**
 * @file 查询运行事件轨迹。
 * @implementation 按运行 ID 请求事件及总数，并将取消信号传给接口。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { runEventSchema } from '@shared/types';
import { api } from '@/api/client';
import { runKeys } from './keys';

export const runTraceResponseSchema = z.object({
  events: z.array(runEventSchema),
  eventCount: z.number(),
});
export type RunTraceResponse = z.infer<typeof runTraceResponseSchema>;

export const runTraceQuery = (runId: string) =>
  queryOptions({
    queryKey: runKeys.trace(runId),
    meta: { refreshOnSseReconnect: true },
    queryFn: ({ signal }) =>
      api(`/api/runs/${encodeURIComponent(runId)}/trace`, {
        signal,
        schema: runTraceResponseSchema,
      }),
    retry: false,
    staleTime: 0,
  });

export function useRunTrace(runId: string) {
  return useQuery(runTraceQuery(runId));
}
