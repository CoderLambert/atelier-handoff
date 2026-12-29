/**
 * @file 管理运行中定时脚本的内存实时输出缓冲与节流瞬态 SSE 推送。
 * @implementation 按 200ms 或 16KB 阈值节流广播 schedule.run.output 瞬态事件（零 SQLite 写入），同时维护只读活跃已刷新快照供晚打开面板补齐，结束后统一清理定时器与内存引用。
 * @updated 2026-12-29T04:12:00-08:00
 */
import {
  SCHEDULE_SCRIPT_LIVE_CHUNK_MAX_BYTES,
  SCHEDULE_SCRIPT_LIVE_FLUSH_INTERVAL_MS,
  type ScheduleRunOutputEvent,
} from '#shared/schedules.js';
import type { ScriptOutputChunkEvent } from './script-runner.js';

export interface ActiveScriptLiveOutput {
  readonly taskId: string;
  readonly runRecordId: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly seq: number;
  readonly elapsedMs: number;
}

interface InternalLiveBuffer {
  readonly taskId: string;
  readonly runRecordId: string;
  readonly startedAt: number;
  flushedStdout: string;
  flushedStderr: string;
  flushedTruncated: boolean;
  truncated: boolean;
  seq: number;
  pendingStdout: string;
  pendingStderr: string;
  pendingTruncatedStream: 'stdout' | 'stderr' | null;
  flushTimer: ReturnType<typeof setTimeout> | undefined;
  disposed: boolean;
}

function splitUtf8Chunks(text: string, maxBytes: number): string[] {
  if (!text) return [];
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return [text];
  const parts: string[] = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < text.length;) {
    const codePoint = text.codePointAt(i);
    const charLen = codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
    const charBytes =
      codePoint === undefined
        ? 0
        : codePoint <= 0x7f
          ? 1
          : codePoint <= 0x7ff
            ? 2
            : codePoint <= 0xffff
              ? 3
              : 4;
    if (bytes + charBytes > maxBytes && i > start) {
      parts.push(text.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += charBytes;
    i += charLen;
  }
  if (start < text.length) {
    parts.push(text.slice(start));
  }
  return parts;
}

export function createScriptLiveOutputTracker(
  emitEphemeral: (event: { type: 'schedule.run.output'; payload: ScheduleRunOutputEvent }) => void,
) {
  const activeBuffers = new Map<string, InternalLiveBuffer>();

  function clearBufferTimer(entry: InternalLiveBuffer): void {
    if (entry.flushTimer !== undefined) {
      clearTimeout(entry.flushTimer);
      entry.flushTimer = undefined;
    }
  }

  function emitStream(entry: InternalLiveBuffer, stream: 'stdout' | 'stderr', text: string): void {
    const chunks = splitUtf8Chunks(text, SCHEDULE_SCRIPT_LIVE_CHUNK_MAX_BYTES);
    const elapsedMs = Math.max(0, Date.now() - entry.startedAt);
    for (const chunk of chunks) {
      entry.seq += 1;
      if (stream === 'stdout') {
        entry.flushedStdout += chunk;
      } else {
        entry.flushedStderr += chunk;
      }
      if (entry.truncated) {
        entry.flushedTruncated = true;
      }
      try {
        emitEphemeral({
          type: 'schedule.run.output',
          payload: {
            taskId: entry.taskId,
            runRecordId: entry.runRecordId,
            stream,
            seq: entry.seq,
            chunk,
            truncated: entry.truncated,
            elapsedMs,
          },
        });
      } catch {
        // Ignore ephemeral SSE broadcast errors during shutdown.
      }
    }
  }

  function flushEntry(entry: InternalLiveBuffer): void {
    clearBufferTimer(entry);
    const out = entry.pendingStdout;
    const err = entry.pendingStderr;
    const truncStream = entry.pendingTruncatedStream;
    entry.pendingStdout = '';
    entry.pendingStderr = '';
    entry.pendingTruncatedStream = null;

    if (out) emitStream(entry, 'stdout', out);
    if (err) emitStream(entry, 'stderr', err);

    if (!out && !err && truncStream) {
      entry.seq += 1;
      entry.flushedTruncated = true;
      try {
        emitEphemeral({
          type: 'schedule.run.output',
          payload: {
            taskId: entry.taskId,
            runRecordId: entry.runRecordId,
            stream: truncStream,
            seq: entry.seq,
            chunk: '',
            truncated: true,
            elapsedMs: Math.max(0, Date.now() - entry.startedAt),
          },
        });
      } catch {
        // Ignore ephemeral SSE broadcast errors during shutdown.
      }
    }
  }

  function start(taskId: string, runRecordId: string) {
    const entry: InternalLiveBuffer = {
      taskId,
      runRecordId,
      startedAt: Date.now(),
      flushedStdout: '',
      flushedStderr: '',
      flushedTruncated: false,
      truncated: false,
      seq: 0,
      pendingStdout: '',
      pendingStderr: '',
      pendingTruncatedStream: null,
      flushTimer: undefined,
      disposed: false,
    };
    activeBuffers.set(runRecordId, entry);

    const scheduleFlush = () => {
      if (entry.disposed || entry.flushTimer !== undefined) return;
      entry.flushTimer = setTimeout(() => {
        entry.flushTimer = undefined;
        if (!entry.disposed) flushEntry(entry);
      }, SCHEDULE_SCRIPT_LIVE_FLUSH_INTERVAL_MS);
      entry.flushTimer.unref?.();
    };

    const push = (event: ScriptOutputChunkEvent) => {
      if (entry.disposed) return;
      if (event.truncated) {
        entry.truncated = true;
        if (!event.chunk) {
          entry.pendingTruncatedStream = event.stream;
        }
      }
      if (event.chunk) {
        if (event.stream === 'stdout') {
          entry.pendingStdout += event.chunk;
        } else {
          entry.pendingStderr += event.chunk;
        }
      }
      const pendingBytes =
        Buffer.byteLength(entry.pendingStdout, 'utf8') +
        Buffer.byteLength(entry.pendingStderr, 'utf8');
      if (pendingBytes >= SCHEDULE_SCRIPT_LIVE_CHUNK_MAX_BYTES) {
        flushEntry(entry);
      } else {
        scheduleFlush();
      }
    };

    const dispose = (flushRemaining = true) => {
      if (entry.disposed) return;
      if (flushRemaining) {
        flushEntry(entry);
      } else {
        clearBufferTimer(entry);
      }
      entry.disposed = true;
      entry.pendingStdout = '';
      entry.pendingStderr = '';
      activeBuffers.delete(runRecordId);
    };

    return { push, flush: () => flushEntry(entry), dispose };
  }

  function getSnapshot(taskId: string, runRecordId: string): ActiveScriptLiveOutput | null {
    const entry = activeBuffers.get(runRecordId);
    if (!entry || entry.disposed || entry.taskId !== taskId) return null;
    return {
      taskId: entry.taskId,
      runRecordId: entry.runRecordId,
      stdout: entry.flushedStdout,
      stderr: entry.flushedStderr,
      truncated: entry.flushedTruncated,
      seq: entry.seq,
      elapsedMs: Math.max(0, Date.now() - entry.startedAt),
    };
  }

  return { start, getSnapshot };
}
