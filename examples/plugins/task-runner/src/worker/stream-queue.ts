/**
 * @file examples/plugins/task-runner/src/worker/stream-queue.ts
 * @implementation Task Runner 输出流背压窗口与队列排空管理。
 * @updated 2026-12-26
 */

import { activeStreams, STREAM_WINDOW_BYTES, type StreamState, type TaskRun } from './types';

export function pushToStream(streamState: StreamState | null, chunk: string): void {
  if (!streamState || streamState.cancelled || !chunk) return;
  const bytes = Buffer.byteLength(chunk, 'utf8');
  streamState.queue.push({ data: chunk, bytes });
  drainStream(streamState);
}

export function drainStream(streamState: StreamState | null): void {
  if (!streamState || streamState.cancelled) return;
  while (
    streamState.queue.length > 0 &&
    streamState.sentBytes - streamState.ackedBytes < STREAM_WINDOW_BYTES
  ) {
    const item = streamState.queue.shift();
    if (!item) break;
    process.send?.({
      kind: 'stream.chunk',
      streamId: streamState.streamId,
      data: item.data,
      bytes: item.bytes,
    });
    streamState.sentBytes += item.bytes;
  }
  if (streamState.pendingEnd && streamState.queue.length === 0) {
    const result = streamState.pendingEnd;
    streamState.pendingEnd = null;
    activeStreams.delete(streamState.streamId);
    process.send?.({
      kind: 'stream.end',
      streamId: streamState.streamId,
      result,
    });
  }
}

export function finishStream(streamState: StreamState | null, result: TaskRun): void {
  if (!streamState || streamState.cancelled) return;
  streamState.pendingEnd = result;
  drainStream(streamState);
}

/* ── PTY Task Execution Engine ── */
