/**
 * @file 将既有工作区事件流中的会话提示路由到窗口缓存。
 * @implementation 普通变更按可见性合并，运行控制立即追赶，撤权先回收资源。
 * @updated 2027-01-01T16:17:27+08:00
 */
import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { RunEvent } from '@shared/types';
import { purgeTranscript } from './transcript-purge';
import { scheduleTranscriptWake, transcriptMetadataKey, wakeTranscript } from './transcript-query';

const notification = z.object({ payload: z.object({ sessionId: z.string().min(1) }) });

const urgentStatuses = new Set(['stopping', 'stopped', 'completed', 'failed', 'interrupted']);

export function notifyTranscriptRunEvent(
  client: QueryClient,
  { sessionId, type, payload }: Pick<RunEvent, 'sessionId' | 'type' | 'payload'>,
) {
  if (!sessionId) return false;
  const status = payload?.status;
  if (
    type.startsWith('permission.') ||
    type === 'sdk.error' ||
    type === 'run.finished' ||
    (type === 'run.status_changed' && typeof status === 'string' && urgentStatuses.has(status))
  ) {
    wakeTranscript(client, sessionId);
    const filters = { queryKey: transcriptMetadataKey(sessionId), type: 'active' } as const;
    // A cold context fetch can also precede this event. Cancel before refetching
    // so its earlier view of controls cannot publish after the urgent signal.
    void client.cancelQueries(filters);
    void client.invalidateQueries(filters);
    return true;
  }
  scheduleTranscriptWake(client, sessionId);
  return false;
}

export function listenTranscriptEvents(
  source: EventTarget,
  client: QueryClient,
  refresh: () => void,
) {
  for (const name of ['transcript.changed', 'transcript.authorization-changed']) {
    source.addEventListener(name, (event) => {
      if (!(event instanceof MessageEvent) || typeof event.data !== 'string') return;
      let input: unknown;
      try {
        input = JSON.parse(event.data);
      } catch {
        return;
      }
      const result = notification.safeParse(input);
      if (!result.success) return;
      const { sessionId } = result.data.payload;
      if (name === 'transcript.authorization-changed') {
        purgeTranscript(client, sessionId, 'recheck');
        refresh();
      } else {
        scheduleTranscriptWake(client, sessionId);
      }
    });
  }
}
