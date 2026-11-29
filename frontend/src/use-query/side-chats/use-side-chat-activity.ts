/**
 * @file 聚合侧聊是否仍有运行、队列或待审批。
 * @implementation 复用子会话快照查询，区分忙碌、读取中和读取失败。
 * @updated 2026-11-30T00:32+08:00
 */
import { useQueries } from '@tanstack/react-query';
import { activeStatuses } from '@shared/types';
import { sessionSnapshotOptions } from '@/use-query/sessions/use-session-snapshot';
import type { Snapshot } from '@/api/types';

export function hasSideChatActivity(snapshot: Snapshot) {
  return (
    snapshot.runs.some((run) => activeStatuses.includes(run.status)) ||
    Boolean(snapshot.messageQueue?.items.length) ||
    snapshot.permissions.some(({ status }) => status === 'pending')
  );
}

export function useSideChatActivity(ids: readonly string[]) {
  return useQueries({
    queries: ids.map(sessionSnapshotOptions),
    combine: (queries) => ({
      pending: queries.some((query) => query.isPending),
      unavailable: queries.some((query) => query.isError),
      busy: queries.some(({ data }) => data && hasSideChatActivity(data)),
      retry: () => Promise.all(queries.map((query) => query.refetch())),
    }),
  });
}
