/**
 * @file 请求只读核对 Gemini 任务轮次。
 * @implementation 校验请求与响应并刷新发起操作的项目会话快照。
 * @updated 2027-01-01T12:00:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  cloudTurnActionRequestSchema,
  cloudTurnResponseSchema,
  type CloudTurnActionRequest,
} from '@shared/desktop/cloud-sessions';
import { api } from '@/api/client';
import { browserKeys } from './keys';

export function useRecheckCloudTurn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CloudTurnActionRequest) =>
      api('/api/cloud-sessions/turns/recheck', {
        method: 'POST',
        body: cloudTurnActionRequestSchema.parse(payload),
        schema: cloudTurnResponseSchema,
      }),
    retry: false,
    onSettled: (_result, _error, payload) =>
      queryClient.invalidateQueries({ queryKey: browserKeys.cloudTurns(payload.projectId) }),
  });
}
