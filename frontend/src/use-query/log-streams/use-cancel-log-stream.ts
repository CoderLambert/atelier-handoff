/**
 * @file 取消正在后台执行的实时任务日志流（LogStream）。
 * @implementation 调用 cancel 接口中止关联子进程组，并即时同步对应 streamId 的元数据缓存。
 * @updated 2026-12-26T12:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cancelLogStreamResponseSchema } from '@shared/log-streams';
import { api } from '@/api/client';
import { updateLogStreamBufferState } from './events-bus';
import { logStreamKeys } from './keys';

export function useCancelLogStream() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (streamId: string) =>
      api(`/api/log-streams/${encodeURIComponent(streamId)}/cancel`, {
        method: 'POST',
        body: {},
        schema: cancelLogStreamResponseSchema,
      }),
    onSuccess: (res) => {
      queryClient.setQueryData(logStreamKeys.meta(res.streamId), res.meta);
      updateLogStreamBufferState(res.streamId, (prev) => ({
        ...prev,
        status: res.meta.status,
      }));
    },
  });
}
