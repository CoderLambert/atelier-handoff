/**
 * @file 清理已撤权或删除会话的时间线与相关资源。
 * @implementation 取消排序窗口、工具详情、正文、提问索引和快照请求，撤权时只重读活跃范围。
 * @updated 2027-01-01T14:00:00+08:00
 */
import type { QueryClient } from '@tanstack/react-query';
import type { Snapshot } from '@/api/types';
import { runKeys } from '@/use-query/runs/keys';
import { sessionKeys } from './keys';
import { transcriptBodyKeyPrefix, transcriptQueryKey, wakeTranscript } from './transcript-query';
import { clearTranscriptReceipts } from './transcript-receipt-cache';

export function purgeTranscript(
  client: QueryClient,
  sessionId: string,
  mode: 'recheck' | 'delete',
) {
  clearTranscriptReceipts(client, { sessionId });
  const snapshotKey = sessionKeys.snapshot(sessionId);
  const snapshots = client.getQueriesData<Snapshot>({ queryKey: snapshotKey });
  const runIds = new Set(
    snapshots.flatMap(([, snapshot]) => snapshot?.runs?.map(({ id }) => id) ?? []),
  );
  for (const id of runIds) client.removeQueries({ queryKey: runKeys.trace(id), exact: true });
  const keys = [
    snapshotKey,
    [transcriptBodyKeyPrefix, sessionId],
    ['transcript-questions', sessionId],
  ];
  for (const queryKey of keys) client.removeQueries({ queryKey });
  if (mode === 'recheck') wakeTranscript(client, sessionId, true);
  else client.removeQueries({ queryKey: transcriptQueryKey(sessionId).slice(0, 2) });
}
