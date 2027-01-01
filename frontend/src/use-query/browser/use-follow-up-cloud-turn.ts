/**
 * @file 在已核验的 Gemini 原会话发送追问。
 * @implementation 校验请求与响应并刷新发起操作的项目会话快照。
 * @updated 2027-01-01T12:00:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  cloudTurnFollowUpRequestSchema,
  cloudTurnResponseSchema,
  type CloudTurnFollowUpRequest,
} from '@shared/desktop/cloud-sessions';
import { api } from '@/api/client';
import { browserKeys } from './keys';

export function useFollowUpCloudTurn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CloudTurnFollowUpRequest) =>
      api('/api/cloud-sessions/turns/follow-up', {
        method: 'POST',
        body: cloudTurnFollowUpRequestSchema.parse(payload),
        schema: cloudTurnResponseSchema,
      }),
    retry: false,
    onSettled: (_result, _error, payload) =>
      queryClient.invalidateQueries({ queryKey: browserKeys.cloudTurns(payload.projectId) }),
  });
}
