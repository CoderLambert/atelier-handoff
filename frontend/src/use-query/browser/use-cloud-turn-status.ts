/**
 * @file 查询当前项目的 Gemini 任务会话轮次。
 * @implementation 复用项目缓存并仅对活跃轮次持续轮询。
 * @updated 2027-01-01T12:00:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import {
  cloudTurnStatusRequestSchema,
  cloudTurnStatusResponseSchema,
  type CloudTurn,
} from '@shared/desktop/cloud-sessions';
import { api } from '@/api/client';
import { browserKeys } from './keys';

export function isCloudTurnActive(status: CloudTurn['status']): boolean {
  return status === 'preparing' || status === 'submitting' || status === 'waiting';
}

export function useCloudTurnStatus(projectId: string, watch = false) {
  return useQuery({
    queryKey: browserKeys.cloudTurns(projectId),
    queryFn: ({ signal }) =>
      api('/api/cloud-sessions/turns/status', {
        method: 'POST',
        body: cloudTurnStatusRequestSchema.parse({ projectId }),
        schema: cloudTurnStatusResponseSchema,
        signal,
      }),
    retry: 1,
    staleTime: 1_000,
    refetchInterval: (query) =>
      watch && query.state.data?.turns.some((turn) => isCloudTurnActive(turn.status))
        ? 2_000
        : false,
  });
}
