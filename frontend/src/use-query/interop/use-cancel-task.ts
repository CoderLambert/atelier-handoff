/**
 * @file 取消当前会话发出的协作任务。
 * @implementation 以服务端返回的权威状态更新同一来源会话，放弃并发的旧查询。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { collaborationViewSchema } from '@shared/sessions/interop/collaboration';
import { api } from '@/api/client';
import { interopKeys } from './keys';

export function useCancelTask(projectId: string, sessionId: string) {
  const client = useQueryClient();
  const queryKey = interopKeys.collaboration(projectId, sessionId);
  return useMutation({
    mutationFn: (taskId: string) =>
      api('/api/interop/collaboration/cancel', {
        method: 'POST',
        body: { projectId, sessionId, taskId },
        schema: collaborationViewSchema,
      }),
    retry: false,
    onSuccess: async (view) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, view);
    },
  });
}
