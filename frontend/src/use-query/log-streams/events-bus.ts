/**
 * @file 维护实时日志流（LogStream）的外部增量文本缓冲区与瞬态 SSE 事件总线。
 * @implementation 基于 useSyncExternalStore 隔离高频 stdout 文本追加与无关 React 子树重渲染；所有订阅者回调均包裹 try/catch 防级联击穿，并缓存不可变快照引用保证 getSnapshot 引用稳定。
 * @updated 2026-12-26T12:25:00+08:00
 */
import {
  logStreamUpdatedEventSchema,
  type LogStreamStatus,
  type LogStreamUpdatedEvent,
} from '@shared/log-streams';

export interface LogStreamBufferSnapshot {
  readonly streamId: string;
  readonly text: string;
  readonly loadedOffset: number;
  readonly knownTotalChars: number;
  readonly truncated: boolean;
  readonly status: LogStreamStatus | null;
  readonly eof: boolean;
  readonly isFetching: boolean;
  readonly error: string | null;
  readonly reconnectEpoch: number;
}

interface StreamBufferEntry {
  snapshot: LogStreamBufferSnapshot;
  readonly listeners: Set<() => void>;
}

const EMPTY_SNAPSHOTS = new Map<string, LogStreamBufferSnapshot>();
const entries = new Map<string, StreamBufferEntry>();
const updateListeners = new Set<(event: LogStreamUpdatedEvent) => void>();

function createInitialSnapshot(streamId: string): LogStreamBufferSnapshot {
  return Object.freeze({
    streamId,
    text: '',
    loadedOffset: 0,
    knownTotalChars: 0,
    truncated: false,
    status: null,
    eof: false,
    isFetching: false,
    error: null,
    reconnectEpoch: 0,
  });
}

function ensureEntry(streamId: string): StreamBufferEntry {
  let entry = entries.get(streamId);
  if (!entry) {
    entry = {
      snapshot: createInitialSnapshot(streamId),
      listeners: new Set(),
    };
    entries.set(streamId, entry);
    // Bound retained stream buffers to avoid unbounded memory growth over long sessions.
    if (entries.size > 80) {
      for (const [id, candidate] of entries) {
        if (entries.size <= 80) break;
        if (candidate.listeners.size === 0 && id !== streamId) {
          entries.delete(id);
        }
      }
    }
  }
  return entry;
}

function notifyEntryListeners(entry: StreamBufferEntry): void {
  for (const listener of entry.listeners) {
    try {
      listener();
    } catch (err) {
      console.warn('[log-streams] subscriber callback threw:', err);
    }
  }
}

export function getLogStreamBufferSnapshot(
  streamId: string | null | undefined,
): LogStreamBufferSnapshot {
  if (!streamId) {
    let empty = EMPTY_SNAPSHOTS.get('');
    if (!empty) {
      empty = createInitialSnapshot('');
      EMPTY_SNAPSHOTS.set('', empty);
    }
    return empty;
  }
  const existing = entries.get(streamId);
  if (existing) return existing.snapshot;
  let cachedEmpty = EMPTY_SNAPSHOTS.get(streamId);
  if (!cachedEmpty) {
    cachedEmpty = createInitialSnapshot(streamId);
    if (EMPTY_SNAPSHOTS.size > 64) EMPTY_SNAPSHOTS.clear();
    EMPTY_SNAPSHOTS.set(streamId, cachedEmpty);
  }
  return cachedEmpty;
}

export function subscribeLogStreamBuffer(
  streamId: string | null | undefined,
  listener: () => void,
): () => void {
  if (!streamId) return () => {};
  const entry = ensureEntry(streamId);
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
  };
}

export function updateLogStreamBufferState(
  streamId: string,
  updater: (prev: LogStreamBufferSnapshot) => LogStreamBufferSnapshot,
): LogStreamBufferSnapshot {
  const entry = ensureEntry(streamId);
  const next = updater(entry.snapshot);
  if (next === entry.snapshot) return entry.snapshot;
  entry.snapshot = Object.freeze({ ...next });
  notifyEntryListeners(entry);
  return entry.snapshot;
}

export function subscribeLogStreamUpdatedEvents(
  listener: (event: LogStreamUpdatedEvent) => void,
): () => void {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
}

export function publishLogStreamUpdatedEvent(rawPayload: unknown): void {
  const parsed = logStreamUpdatedEventSchema.safeParse(rawPayload);
  if (!parsed.success) return;
  const event = parsed.data;
  const entry = entries.get(event.streamId);
  if (entry) {
    const prev = entry.snapshot;
    const nextTotal = Math.max(prev.knownTotalChars, event.totalChars);
    const nextEof = event.status !== 'running' && prev.loadedOffset >= nextTotal;
    if (
      nextTotal !== prev.knownTotalChars ||
      event.status !== prev.status ||
      nextEof !== prev.eof
    ) {
      entry.snapshot = Object.freeze({
        ...prev,
        knownTotalChars: nextTotal,
        status: event.status,
        eof: nextEof,
      });
      notifyEntryListeners(entry);
    }
  }
  for (const listener of updateListeners) {
    try {
      listener(event);
    } catch (err) {
      console.warn('[log-streams] event listener threw:', err);
    }
  }
}

export function notifyLogStreamSseReconnected(): void {
  for (const entry of entries.values()) {
    if (entry.listeners.size === 0) continue;
    if (entry.snapshot.eof) continue;
    entry.snapshot = Object.freeze({
      ...entry.snapshot,
      reconnectEpoch: entry.snapshot.reconnectEpoch + 1,
    });
    notifyEntryListeners(entry);
  }
}

export function resetLogStreamBuffersForTest(): void {
  entries.clear();
  updateListeners.clear();
  EMPTY_SNAPSHOTS.clear();
}
