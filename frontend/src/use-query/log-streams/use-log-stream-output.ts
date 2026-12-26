/**
 * @file 按单调字符偏移游标增量拉取实时任务日志流文本并同步至外部缓冲区。
 * @implementation 消费 log_stream.updated 信标与重连信号，串行按 loadedOffset 追尾拉取，零重复下载已读内容且不在每次 stdout 追加时刷 QueryClient 缓存。
 * @updated 2026-12-26T12:25:00+08:00
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { logStreamOutputPageSchema, type LogStreamOutputPage } from '@shared/log-streams';
import { api } from '@/api/client';
import {
  getLogStreamBufferSnapshot,
  subscribeLogStreamBuffer,
  updateLogStreamBufferState,
} from './events-bus';

export const LOG_STREAM_PAGE_LIMIT = 32_000;

export function logStreamDownloadUrl(streamId: string): string {
  return `/api/log-streams/${encodeURIComponent(streamId)}/output?download=1`;
}

export function fetchLogStreamOutputPage(
  streamId: string,
  offset: number,
  limit = LOG_STREAM_PAGE_LIMIT,
  signal?: AbortSignal,
): Promise<LogStreamOutputPage> {
  return api(
    `/api/log-streams/${encodeURIComponent(streamId)}/output?offset=${offset}&limit=${limit}`,
    {
      signal,
      schema: logStreamOutputPageSchema,
    },
  );
}

export function useLogStreamOutput(
  streamId: string | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  const enabled = (options?.enabled ?? true) && Boolean(streamId);
  const snapshot = useSyncExternalStore(
    useCallback((listener) => subscribeLogStreamBuffer(streamId, listener), [streamId]),
    useCallback(() => getLogStreamBufferSnapshot(streamId), [streamId]),
    useCallback(() => getLogStreamBufferSnapshot(streamId), [streamId]),
  );

  const pumpingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const pump = useCallback(async (targetStreamId: string) => {
    if (pumpingRef.current) return;
    pumpingRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;

    updateLogStreamBufferState(targetStreamId, (prev) =>
      prev.isFetching && prev.error === null ? prev : { ...prev, isFetching: true, error: null },
    );

    try {
      // Drain all available pages sequentially until caught up or aborted.
      while (!controller.signal.aborted) {
        const current = getLogStreamBufferSnapshot(targetStreamId);
        const page = await fetchLogStreamOutputPage(
          targetStreamId,
          current.loadedOffset,
          LOG_STREAM_PAGE_LIMIT,
          controller.signal,
        );
        if (controller.signal.aborted) break;

        const updated = updateLogStreamBufferState(targetStreamId, (prev) => {
          // Only append strictly advancing bytes beyond prev.loadedOffset.
          let nextText = prev.text;
          let nextOffset = prev.loadedOffset;
          if (page.offset <= prev.loadedOffset) {
            const skip = prev.loadedOffset - page.offset;
            if (skip < page.text.length) {
              const delta = page.text.slice(skip);
              nextText = prev.text + delta;
              nextOffset = prev.loadedOffset + delta.length;
            }
          }
          const nextKnownTotal = Math.max(prev.knownTotalChars, page.totalChars, nextOffset);
          const isDone = page.eof || (page.status !== 'running' && page.nextOffset === null);
          return {
            ...prev,
            text: nextText,
            loadedOffset: nextOffset,
            knownTotalChars: nextKnownTotal,
            truncated: page.truncated,
            status: page.status,
            eof: isDone,
            error: null,
          };
        });

        if (page.nextOffset === null && updated.loadedOffset >= updated.knownTotalChars) {
          break;
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        const message = err instanceof Error ? err.message : String(err);
        updateLogStreamBufferState(targetStreamId, (prev) => ({
          ...prev,
          error: message,
        }));
      }
    } finally {
      pumpingRef.current = false;
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      updateLogStreamBufferState(targetStreamId, (prev) =>
        prev.isFetching ? { ...prev, isFetching: false } : prev,
      );
    }
  }, []);

  // Trigger initial fetch or catch-up whenever knownTotalChars advances, status finishes, or SSE reconnects.
  useEffect(() => {
    if (!enabled || !streamId) return;
    if (snapshot.eof) return;
    const needsInitial = snapshot.status === null && !snapshot.isFetching && !snapshot.error;
    const hasUnread = snapshot.knownTotalChars > snapshot.loadedOffset;
    const finishedWithPotentialTail =
      snapshot.status !== null && snapshot.status !== 'running' && !snapshot.eof;
    if (needsInitial || hasUnread || finishedWithPotentialTail) {
      void pump(streamId);
    }
  }, [
    enabled,
    pump,
    snapshot.eof,
    snapshot.error,
    snapshot.isFetching,
    snapshot.knownTotalChars,
    snapshot.loadedOffset,
    snapshot.reconnectEpoch,
    snapshot.status,
    streamId,
  ]);

  // Fallback gentle poll while stream is actively running in case an ephemeral SSE frame is dropped.
  useEffect(() => {
    if (!enabled || !streamId || snapshot.eof) return;
    if (snapshot.status !== null && snapshot.status !== 'running') return;
    const timer = setInterval(() => {
      void pump(streamId);
    }, 2_000);
    return () => clearInterval(timer);
  }, [enabled, pump, snapshot.eof, snapshot.status, streamId]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      pumpingRef.current = false;
    };
  }, [streamId]);

  const retry = useCallback(() => {
    if (!streamId) return;
    updateLogStreamBufferState(streamId, (prev) => ({ ...prev, error: null }));
    void pump(streamId);
  }, [pump, streamId]);

  return {
    ...snapshot,
    retry,
  };
}
