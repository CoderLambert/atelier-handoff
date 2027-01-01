/**
 * @file 发起 Gemini 任务会话并登记首轮。
 * @implementation 校验请求与响应并刷新发起操作的项目会话快照。
 * @updated 2027-01-01T12:00:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  cloudTurnStartRequestSchema,
  cloudTurnResponseSchema,
  type CloudTurnStartRequest,
} from '@shared/desktop/cloud-sessions';
import { api } from '@/api/client';
import { browserKeys } from './keys';

export function useStartCloudTurn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CloudTurnStartRequest) =>
      api('/api/cloud-sessions/turns/start', {
        method: 'POST',
        body: cloudTurnStartRequestSchema.parse(payload),
        schema: cloudTurnResponseSchema,
      }),
    retry: false,
    onSettled: (_result, _error, payload) =>
      queryClient.invalidateQueries({ queryKey: browserKeys.cloudTurns(payload.projectId) }),
  });
}
