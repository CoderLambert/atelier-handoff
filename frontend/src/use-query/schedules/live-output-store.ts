/**
 * @file 维护运行中定时脚本的轻量级外部实时日志 Store。
 * @implementation 配合 useSyncExternalStore 消费瞬态 SSE 日志增量与晚打开快照，支持中段接入无损合并、不可变快照引用稳定、按 seq 去重防乱序、终态自动清理并隔离订阅回调异常。
 * @updated 2026-12-29T04:12:00-08:00
 */
import { useCallback, useSyncExternalStore } from 'react';
import { scheduleRunOutputEventSchema, type ScheduleRunOutputEvent } from '@shared/schedules';

export interface LiveScriptOutputSnapshot {
  readonly runRecordId: string;
  readonly taskId: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly elapsedMs: number;
  readonly lastSeq: number;
  readonly hydrated: boolean;
}

export interface LiveScriptOutputHydration {
  readonly runRecordId: string;
  readonly taskId: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly elapsedMs: number;
  readonly seq: number;
}

interface BufferedChunk {
  readonly seq: number;
  readonly stream: 'stdout' | 'stderr';
  readonly chunk: string;
}

const snapshots = new Map<string, LiveScriptOutputSnapshot>();
const unhydratedChunks = new Map<string, BufferedChunk[]>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (error) {
      console.warn('[schedules/live-output-store] subscriber threw:', error);
    }
  }
}

export function subscribeLiveScriptOutput(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLiveScriptOutputSnapshot(runRecordId?: string): LiveScriptOutputSnapshot | null {
  if (!runRecordId) return null;
  return snapshots.get(runRecordId) ?? null;
}

export function appendLiveScriptOutput(event: ScheduleRunOutputEvent): void {
  const existing = snapshots.get(event.runRecordId);
  if (existing && event.seq <= existing.lastSeq) {
    return;
  }
  const hydrated = existing ? existing.hydrated : event.seq === 1;
  if (!hydrated) {
    const queue = unhydratedChunks.get(event.runRecordId) ?? [];
    queue.push({ seq: event.seq, stream: event.stream, chunk: event.chunk });
    unhydratedChunks.set(event.runRecordId, queue);
  }
  const next: LiveScriptOutputSnapshot = {
    runRecordId: event.runRecordId,
    taskId: event.taskId,
    stdout:
      event.stream === 'stdout'
        ? `${existing?.stdout ?? ''}${event.chunk}`
        : (existing?.stdout ?? ''),
    stderr:
      event.stream === 'stderr'
        ? `${existing?.stderr ?? ''}${event.chunk}`
        : (existing?.stderr ?? ''),
    truncated: Boolean(existing?.truncated || event.truncated),
    elapsedMs: Math.max(existing?.elapsedMs ?? 0, event.elapsedMs),
    lastSeq: event.seq,
    hydrated,
  };
  snapshots.set(event.runRecordId, next);
  notify();
}

export function publishLiveScriptOutputEvent(raw: unknown): void {
  const parsed = scheduleRunOutputEventSchema.safeParse(raw);
  if (!parsed.success) return;
  appendLiveScriptOutput(parsed.data);
}

export function hydrateLiveScriptOutput(snapshot: LiveScriptOutputHydration): void {
  const existing = snapshots.get(snapshot.runRecordId);
  if (existing && existing.hydrated && existing.lastSeq >= snapshot.seq) {
    return;
  }

  let stdout = snapshot.stdout;
  let stderr = snapshot.stderr;
  let lastSeq = snapshot.seq;

  if (existing && !existing.hydrated) {
    const pending = unhydratedChunks.get(snapshot.runRecordId) ?? [];
    for (const item of pending) {
      if (item.seq > snapshot.seq) {
        if (item.stream === 'stdout') {
          stdout += item.chunk;
        } else {
          stderr += item.chunk;
        }
        if (item.seq > lastSeq) {
          lastSeq = item.seq;
        }
      }
    }
    unhydratedChunks.delete(snapshot.runRecordId);
  }

  const next: LiveScriptOutputSnapshot = {
    runRecordId: snapshot.runRecordId,
    taskId: snapshot.taskId,
    stdout,
    stderr,
    truncated: Boolean(existing?.truncated || snapshot.truncated),
    elapsedMs: Math.max(existing?.elapsedMs ?? 0, snapshot.elapsedMs),
    lastSeq,
    hydrated: true,
  };
  snapshots.set(snapshot.runRecordId, next);
  notify();
}

export function clearLiveScriptOutput(runRecordId?: string): void {
  if (!runRecordId || !snapshots.has(runRecordId)) return;
  snapshots.delete(runRecordId);
  unhydratedChunks.delete(runRecordId);
  notify();
}

export function useLiveScriptOutputSnapshot(runRecordId?: string): LiveScriptOutputSnapshot | null {
  const getSnapshot = useCallback(() => getLiveScriptOutputSnapshot(runRecordId), [runRecordId]);
  return useSyncExternalStore(subscribeLiveScriptOutput, getSnapshot, getSnapshot);
}

export interface ScheduleHistoryFocusRequest {
  readonly taskId: string;
  readonly nonce: number;
}

let historyFocusRequest: ScheduleHistoryFocusRequest | null = null;
let historyFocusNonce = 0;
const focusListeners = new Set<() => void>();

function notifyFocus(): void {
  for (const listener of [...focusListeners]) {
    try {
      listener();
    } catch (error) {
      console.warn('[schedules/live-output-store] focus subscriber threw:', error);
    }
  }
}

export function requestScheduleHistoryFocus(taskId: string): void {
  if (!taskId) return;
  historyFocusNonce += 1;
  historyFocusRequest = { taskId, nonce: historyFocusNonce };
  notifyFocus();
}

export function consumeScheduleHistoryFocus(nonce: number): void {
  if (!historyFocusRequest || historyFocusRequest.nonce !== nonce) return;
  historyFocusRequest = null;
  notifyFocus();
}

function subscribeScheduleHistoryFocus(listener: () => void): () => void {
  focusListeners.add(listener);
  return () => {
    focusListeners.delete(listener);
  };
}

function getScheduleHistoryFocusSnapshot(): ScheduleHistoryFocusRequest | null {
  return historyFocusRequest;
}

export function useScheduleHistoryFocus(): ScheduleHistoryFocusRequest | null {
  return useSyncExternalStore(
    subscribeScheduleHistoryFocus,
    getScheduleHistoryFocusSnapshot,
    getScheduleHistoryFocusSnapshot,
  );
}

export function resetLiveScriptOutputStoreForTest(): void {
  snapshots.clear();
  unhydratedChunks.clear();
  listeners.clear();
  historyFocusRequest = null;
  historyFocusNonce = 0;
  focusListeners.clear();
}
