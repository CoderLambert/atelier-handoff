/**
 * @file 隔离会话回执的在途读取和短期缓存。
 * @implementation 范围或目标失效时切断仍挂载的读取器，并限制闲置缓存规模。
 * @updated 2027-01-01T14:00:00+08:00
 */
import type { QueryClient } from '@tanstack/react-query';
import type { TranscriptScope } from '@shared/sessions/performance/identity';

type ReceiptSelection = { sessionId: string; projectId?: string | null };
type ReceiptTarget = { toolCallId?: string };

const receiptKey = 'transcript-receipt';
const listeners = new Set<() => void>();
const epochs = new Map<string, number>();
let clock = 0;

function epochKey(selection: ReceiptSelection, toolCallId?: string) {
  return JSON.stringify([selection.sessionId, selection.projectId, toolCallId]);
}

export function receiptEpoch(scope: TranscriptScope, toolCallId: string): number {
  return Math.max(
    epochs.get(epochKey({ sessionId: scope.sessionId })) ?? 0,
    epochs.get(epochKey(scope)) ?? 0,
    epochs.get(epochKey({ sessionId: scope.sessionId }, toolCallId)) ?? 0,
    epochs.get(epochKey(scope, toolCallId)) ?? 0,
  );
}

export function subscribeReceiptEpoch(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function receiptQueryKey(scope: TranscriptScope, toolCallId: string, epoch: number) {
  return [
    receiptKey,
    scope.sessionId,
    scope.projectId,
    toolCallId,
    scope.instanceId,
    scope.generation,
    epoch,
  ] as const;
}

export function clearTranscriptReceipts(
  client: QueryClient,
  selection: ReceiptSelection,
  options: ReceiptTarget = {},
) {
  const { sessionId, projectId } = selection;
  epochs.set(epochKey(selection, options.toolCallId), ++clock);
  listeners.forEach((listener) => listener());
  client.removeQueries({
    queryKey: [receiptKey, sessionId],
    predicate: ({ queryKey }) =>
      (projectId === undefined || queryKey[2] === projectId) &&
      (options.toolCallId === undefined || queryKey[3] === options.toolCallId),
  });
}

export function pruneTranscriptReceiptCache(client: QueryClient) {
  const inactive = client
    .getQueryCache()
    .findAll({
      queryKey: [receiptKey],
      type: 'inactive',
      predicate: (query) => query.state.fetchStatus === 'idle',
    })
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
  for (const query of inactive.slice(24)) client.getQueryCache().remove(query);
}
