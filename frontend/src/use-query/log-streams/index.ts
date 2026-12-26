/**
 * @file 聚合导出通用实时任务日志流（LogStream）的前端查询 Hook 与外部事件接口。
 * @implementation 同时导出细粒度查询/取消 Hook 与组合式 useLogStream Hook，供分支验收、插件构建、工单验证等场景直接复用。
 * @updated 2026-12-26T12:25:00+08:00
 */
import { useCallback } from 'react';
import { useCancelLogStream } from './use-cancel-log-stream';
import { useLogStreamMeta } from './use-log-stream-meta';
import { logStreamDownloadUrl, useLogStreamOutput } from './use-log-stream-output';

export { logStreamKeys, type LogStreamScopeQuery } from './keys';
export {
  getLogStreamBufferSnapshot,
  notifyLogStreamSseReconnected,
  publishLogStreamUpdatedEvent,
  resetLogStreamBuffersForTest,
  subscribeLogStreamBuffer,
  subscribeLogStreamUpdatedEvents,
  type LogStreamBufferSnapshot,
} from './events-bus';
export { fetchLogStreamMeta, useLogStreamMeta } from './use-log-stream-meta';
export {
  fetchLogStreamOutputPage,
  LOG_STREAM_PAGE_LIMIT,
  logStreamDownloadUrl,
  useLogStreamOutput,
} from './use-log-stream-output';
export { useCancelLogStream } from './use-cancel-log-stream';
export { fetchLogStreamsByScope, useLogStreamsByScope } from './use-log-streams-by-scope';

export function useLogStream(
  streamId: string | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  const metaQuery = useLogStreamMeta(streamId, options);
  const output = useLogStreamOutput(streamId, options);
  const cancelMutation = useCancelLogStream();

  const cancel = useCallback(() => {
    if (!streamId) return;
    cancelMutation.mutate(streamId);
  }, [cancelMutation, streamId]);

  const meta = metaQuery.data ?? null;
  const status = meta?.status ?? output.status ?? 'running';

  return {
    streamId: streamId ?? null,
    meta,
    status,
    steps: meta?.steps ?? [],
    activeStepIndex: meta?.activeStepIndex ?? -1,
    text: output.text,
    totalChars: Math.max(meta?.totalChars ?? 0, output.knownTotalChars),
    truncated: Boolean(meta?.truncated || output.truncated),
    isLoading: (metaQuery.isPending && !meta) || (output.isFetching && output.text.length === 0),
    error: output.error ?? (metaQuery.error instanceof Error ? metaQuery.error.message : null),
    downloadUrl: streamId ? logStreamDownloadUrl(streamId) : undefined,
    cancel,
    isCancelling: cancelMutation.isPending,
    retry: () => {
      output.retry();
      void metaQuery.refetch();
    },
  };
}
