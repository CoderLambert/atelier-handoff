/**
 * @file 实现通用实时任务日志流管理器（LogStreamService）。
 * @implementation 支持多步骤进度追踪、单调字符偏移增量读取（UTF-16 代理对边界安全切片）、100ms 节流瞬态更新广播、活跃进程取消以及完结后落盘与 LRU 内存淘汰。
 * @updated 2026-12-26T12:15:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  LOG_STREAM_ID_RE,
  logStreamMetaSchema,
  type LogStreamMeta,
  type LogStreamOutputPage,
  type LogStreamStatus,
  type LogStreamStep,
} from '#shared/log-streams/index.js';
import type {
  CreateLogStreamInput,
  FinishLogStreamStepInput,
  LogStreamQueryFilter,
  LogStreamService,
  LogStreamServiceOptions,
  LogStreamWriter,
} from './types.js';

export const DEFAULT_MAX_LOG_STREAM_CHARS = 512_000;
export const DEFAULT_LOG_PAGE_LIMIT = 32_000;
export const MAX_LOG_PAGE_LIMIT = 128_000;
const DEFAULT_MAX_RETAINED_STREAMS = 120;
const DEFAULT_FLUSH_INTERVAL_MS = 100;

interface MutableStreamRecord {
  meta: LogStreamMeta;
  steps: LogStreamStep[];
  text: string | null;
  persisted: boolean;
  abortController: AbortController;
  detachExternalAbort?: () => void;
  flushTimer: ReturnType<typeof setTimeout> | null;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

export function sliceUtf16Safe(
  source: string,
  rawOffset: number,
  rawLimit: number,
): { text: string; offset: number; endOffset: number } {
  const len = source.length;
  let start = Math.max(0, Math.min(len, Math.trunc(rawOffset)));
  if (start > 0 && start < len && isLowSurrogate(source.charCodeAt(start))) {
    start -= 1;
  }
  const clampedLimit = Math.max(1, Math.min(MAX_LOG_PAGE_LIMIT, Math.trunc(rawLimit)));
  let end = Math.min(len, start + clampedLimit);
  if (end > start && end < len && isHighSurrogate(source.charCodeAt(end - 1))) {
    end -= 1;
  }
  return {
    text: source.slice(start, end),
    offset: start,
    endOffset: end,
  };
}

function cloneMeta(meta: LogStreamMeta, steps: readonly LogStreamStep[]): LogStreamMeta {
  return {
    ...meta,
    steps: steps.map((step) => ({ ...step })),
  };
}

export function createLogStreamService(options: LogStreamServiceOptions = {}): LogStreamService {
  const storageDir = options.storageDir;
  const maxChars = options.maxCharsPerStream ?? DEFAULT_MAX_LOG_STREAM_CHARS;
  const maxRetained = options.maxRetainedStreams ?? DEFAULT_MAX_RETAINED_STREAMS;
  const flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
  const nowMs = options.nowMs ?? (() => Date.now());
  const nowIso = () => new Date(nowMs()).toISOString();

  if (storageDir) {
    mkdirSync(storageDir, { recursive: true, mode: 0o700 });
  }

  const records = new Map<string, MutableStreamRecord>();
  const pendingWrites = new Set<Promise<void>>();
  let closed = false;

  function logFilePath(streamId: string): string | null {
    if (!storageDir || !LOG_STREAM_ID_RE.test(streamId)) return null;
    return join(storageDir, `${streamId}.log`);
  }

  function metaFilePath(streamId: string): string | null {
    if (!storageDir || !LOG_STREAM_ID_RE.test(streamId)) return null;
    return join(storageDir, `${streamId}.meta.json`);
  }

  function emitUpdate(record: MutableStreamRecord, immediate: boolean): void {
    if (!options.onUpdate || closed) return;
    const fire = () => {
      record.flushTimer = null;
      if (closed) return;
      try {
        options.onUpdate?.({
          streamId: record.meta.streamId,
          ...(record.meta.projectId ? { projectId: record.meta.projectId } : {}),
          scopeKind: record.meta.scopeKind,
          scopeId: record.meta.scopeId,
          status: record.meta.status,
          activeStepIndex: record.meta.activeStepIndex,
          totalChars: record.meta.totalChars,
          updatedAt: record.meta.updatedAt,
        });
      } catch {
        // Isolate subscriber failures so log streaming never crashes the producer.
      }
    };

    if (immediate || flushIntervalMs <= 0) {
      if (record.flushTimer) {
        clearTimeout(record.flushTimer);
        record.flushTimer = null;
      }
      fire();
      return;
    }

    if (!record.flushTimer) {
      record.flushTimer = setTimeout(fire, flushIntervalMs);
      record.flushTimer.unref?.();
    }
  }

  function persistCompletedRecord(record: MutableStreamRecord): void {
    if (!storageDir) return;
    const logPath = logFilePath(record.meta.streamId);
    const metaPath = metaFilePath(record.meta.streamId);
    if (!logPath || !metaPath) return;

    const textSnapshot = record.text ?? '';
    const metaSnapshot = JSON.stringify(cloneMeta(record.meta, record.steps));
    const task = (async () => {
      try {
        await mkdir(storageDir, { recursive: true, mode: 0o700 });
        await Promise.all([
          writeFile(logPath, textSnapshot, { encoding: 'utf8', mode: 0o600 }),
          writeFile(metaPath, metaSnapshot, { encoding: 'utf8', mode: 0o600 }),
        ]);
        record.persisted = true;
      } catch {
        // Keep text in memory if disk persistence fails.
      }
    })();
    pendingWrites.add(task);
    void task.finally(() => {
      pendingWrites.delete(task);
    });
  }

  function evictIfNeeded(): void {
    if (records.size <= maxRetained) return;
    for (const [id, rec] of records) {
      if (records.size <= maxRetained) break;
      if (rec.meta.status === 'running') continue;
      if (rec.flushTimer) {
        clearTimeout(rec.flushTimer);
        rec.flushTimer = null;
      }
      records.delete(id);
    }
    // Release large completed text buffers from memory once persisted to disk.
    for (const rec of records.values()) {
      if (rec.meta.status !== 'running' && rec.persisted && rec.text !== null) {
        rec.text = null;
      }
    }
  }

  function readDiskMeta(streamId: string): LogStreamMeta | null {
    const metaPath = metaFilePath(streamId);
    if (!metaPath || !existsSync(metaPath)) return null;
    try {
      const raw: unknown = JSON.parse(readFileSync(metaPath, 'utf8'));
      const parsed = logStreamMetaSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  function resolveText(streamId: string, record: MutableStreamRecord | undefined): string | null {
    if (record && record.text !== null) return record.text;
    const logPath = logFilePath(streamId);
    if (!logPath || !existsSync(logPath)) return record ? '' : null;
    try {
      return readFileSync(logPath, 'utf8');
    } catch {
      return null;
    }
  }

  function create(input: CreateLogStreamInput): LogStreamWriter {
    const streamId = `ls_${randomUUID().replaceAll('-', '')}`;
    const timestamp = nowIso();
    const total = Math.max(1, input.steps.length);
    const steps: LogStreamStep[] =
      input.steps.length > 0
        ? input.steps.map((step, index) => ({
            id: step.id ?? `step-${index + 1}`,
            index,
            total,
            label: step.label,
            ...(step.command ? { command: step.command } : {}),
            status: 'pending',
            startOffset: 0,
          }))
        : [
            {
              id: 'step-1',
              index: 0,
              total: 1,
              label: input.title,
              status: 'pending',
              startOffset: 0,
            },
          ];

    const abortController = new AbortController();
    let detachExternalAbort: (() => void) | undefined;
    if (input.externalSignal) {
      if (input.externalSignal.aborted) {
        abortController.abort(input.externalSignal.reason);
      } else {
        const onExternalAbort = () => abortController.abort(input.externalSignal?.reason);
        input.externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        detachExternalAbort = () =>
          input.externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }

    const meta: LogStreamMeta = {
      streamId,
      ...(input.projectId ? { projectId: input.projectId } : {}),
      scopeKind: input.scopeKind,
      scopeId: input.scopeId,
      title: input.title,
      ...(input.subtitle ? { subtitle: input.subtitle } : {}),
      status: 'running',
      steps,
      activeStepIndex: -1,
      totalChars: 0,
      truncated: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    const record: MutableStreamRecord = {
      meta,
      steps,
      text: '',
      persisted: false,
      abortController,
      detachExternalAbort,
      flushTimer: null,
    };
    records.set(streamId, record);
    evictIfNeeded();
    emitUpdate(record, true);

    const appendRaw = (chunk: string) => {
      if (!chunk || record.meta.status !== 'running' || record.meta.truncated) return;
      const current = record.text ?? '';
      const remaining = maxChars - current.length;
      if (remaining <= 0) {
        record.meta = {
          ...record.meta,
          truncated: true,
          updatedAt: nowIso(),
        };
        emitUpdate(record, true);
        return;
      }
      if (chunk.length <= remaining) {
        record.text = current + chunk;
        record.meta = {
          ...record.meta,
          totalChars: record.text.length,
          updatedAt: nowIso(),
        };
        emitUpdate(record, false);
      } else {
        const clipped = sliceUtf16Safe(chunk, 0, remaining).text;
        const notice = `\n...[output truncated at ${maxChars} chars]...\n`;
        record.text = current + clipped + notice;
        record.meta = {
          ...record.meta,
          totalChars: record.text.length,
          truncated: true,
          updatedAt: nowIso(),
        };
        emitUpdate(record, true);
      }
    };

    return {
      streamId,
      signal: abortController.signal,
      startStep(index: number) {
        const step = record.steps[index];
        if (!step || record.meta.status !== 'running') return;
        const ts = nowIso();
        const currentLen = (record.text ?? '').length;
        record.steps[index] = {
          ...step,
          status: 'running',
          startedAt: ts,
          startOffset: currentLen,
        };
        record.meta = {
          ...record.meta,
          activeStepIndex: index,
          updatedAt: ts,
        };
        emitUpdate(record, true);
      },
      append(chunk: string) {
        appendRaw(chunk);
      },
      appendLine(line: string) {
        appendRaw(line.endsWith('\n') ? line : `${line}\n`);
      },
      finishStep(index: number, outcome: FinishLogStreamStepInput) {
        const step = record.steps[index];
        if (!step) return;
        const ts = nowIso();
        const currentLen = (record.text ?? '').length;
        const startedMs = step.startedAt ? Date.parse(step.startedAt) : NaN;
        const computedDuration =
          outcome.durationMs ??
          (Number.isFinite(startedMs) ? Math.max(0, nowMs() - startedMs) : undefined);
        record.steps[index] = {
          ...step,
          status: outcome.status,
          finishedAt: ts,
          endOffset: currentLen,
          ...(computedDuration !== undefined ? { durationMs: computedDuration } : {}),
          ...(outcome.exitCode !== undefined ? { exitCode: outcome.exitCode } : {}),
          ...(outcome.timedOut !== undefined ? { timedOut: outcome.timedOut } : {}),
        };
        record.meta = {
          ...record.meta,
          updatedAt: ts,
        };
        emitUpdate(record, true);
      },
      complete(
        status: Extract<LogStreamStatus, 'succeeded' | 'failed' | 'cancelled'>,
        error?: string,
      ) {
        if (record.meta.status !== 'running') {
          return cloneMeta(record.meta, record.steps);
        }
        record.detachExternalAbort?.();
        record.detachExternalAbort = undefined;
        const ts = nowIso();
        const currentLen = (record.text ?? '').length;
        for (let i = 0; i < record.steps.length; i += 1) {
          const step = record.steps[i];
          if (!step) continue;
          if (step.status === 'running') {
            record.steps[i] = {
              ...step,
              status: status === 'cancelled' ? 'cancelled' : status,
              finishedAt: ts,
              endOffset: currentLen,
            };
          } else if (step.status === 'pending' && status !== 'succeeded') {
            record.steps[i] = {
              ...step,
              status: status === 'cancelled' ? 'cancelled' : 'skipped',
              endOffset: currentLen,
            };
          }
        }
        record.meta = {
          ...record.meta,
          status,
          finishedAt: ts,
          updatedAt: ts,
          ...(error ? { error } : {}),
        };
        persistCompletedRecord(record);
        emitUpdate(record, true);
        evictIfNeeded();
        return cloneMeta(record.meta, record.steps);
      },
      getMeta() {
        return cloneMeta(record.meta, record.steps);
      },
    };
  }

  function getMeta(streamId: string): LogStreamMeta | null {
    if (!LOG_STREAM_ID_RE.test(streamId)) return null;
    const record = records.get(streamId);
    if (record) return cloneMeta(record.meta, record.steps);
    return readDiskMeta(streamId);
  }

  function list(filter: LogStreamQueryFilter = {}): LogStreamMeta[] {
    const matched: LogStreamMeta[] = [];
    for (const record of records.values()) {
      const m = record.meta;
      if (filter.projectId && m.projectId !== filter.projectId) continue;
      if (filter.scopeKind && m.scopeKind !== filter.scopeKind) continue;
      if (filter.scopeId && m.scopeId !== filter.scopeId) continue;
      if (filter.scopePrefix && !m.scopeId.startsWith(filter.scopePrefix)) continue;
      matched.push(cloneMeta(m, record.steps));
    }
    matched.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const cap = filter.limit ?? 50;
    return matched.slice(0, Math.max(1, cap));
  }

  function findLatestByScope(
    scopeKind: string,
    scopeId: string,
    projectId?: string,
  ): LogStreamMeta | null {
    const items = list({ scopeKind, scopeId, projectId, limit: 1 });
    return items[0] ?? null;
  }

  function readOutput(
    streamId: string,
    offset = 0,
    limit = DEFAULT_LOG_PAGE_LIMIT,
  ): LogStreamOutputPage | null {
    const meta = getMeta(streamId);
    if (!meta) return null;
    const record = records.get(streamId);
    const fullText = resolveText(streamId, record);
    if (fullText === null) return null;

    const sliced = sliceUtf16Safe(fullText, offset, limit);
    const hasMore = sliced.endOffset < fullText.length;
    const isFinished = meta.status !== 'running';
    return {
      streamId,
      text: sliced.text,
      offset: sliced.offset,
      nextOffset: hasMore ? sliced.endOffset : null,
      totalChars: fullText.length,
      truncated: meta.truncated,
      status: meta.status,
      eof: isFinished && !hasMore,
    };
  }

  function readFullText(streamId: string): string | null {
    if (!LOG_STREAM_ID_RE.test(streamId)) return null;
    const record = records.get(streamId);
    if (!record && !readDiskMeta(streamId)) return null;
    return resolveText(streamId, record);
  }

  function cancel(streamId: string): { cancelled: boolean; meta: LogStreamMeta } | null {
    if (!LOG_STREAM_ID_RE.test(streamId)) return null;
    const record = records.get(streamId);
    if (!record) {
      const disk = readDiskMeta(streamId);
      return disk ? { cancelled: false, meta: disk } : null;
    }
    if (record.meta.status !== 'running') {
      return { cancelled: false, meta: cloneMeta(record.meta, record.steps) };
    }
    record.abortController.abort(new Error('Log stream cancelled by user'));
    record.detachExternalAbort?.();
    record.detachExternalAbort = undefined;
    const ts = nowIso();
    const currentLen = (record.text ?? '').length;
    for (let i = 0; i < record.steps.length; i += 1) {
      const step = record.steps[i];
      if (!step) continue;
      if (step.status === 'running' || step.status === 'pending') {
        record.steps[i] = {
          ...step,
          status: 'cancelled',
          finishedAt: ts,
          endOffset: currentLen,
        };
      }
    }
    record.meta = {
      ...record.meta,
      status: 'cancelled',
      finishedAt: ts,
      updatedAt: ts,
    };
    persistCompletedRecord(record);
    emitUpdate(record, true);
    return { cancelled: true, meta: cloneMeta(record.meta, record.steps) };
  }

  async function close(): Promise<void> {
    closed = true;
    for (const record of records.values()) {
      if (record.flushTimer) {
        clearTimeout(record.flushTimer);
        record.flushTimer = null;
      }
      record.detachExternalAbort?.();
      if (record.meta.status === 'running') {
        record.abortController.abort(new Error('Server shutting down'));
      }
    }
    if (pendingWrites.size > 0) {
      await Promise.allSettled(Array.from(pendingWrites));
    }
  }

  return {
    create,
    getMeta,
    list,
    findLatestByScope,
    readOutput,
    readFullText,
    cancel,
    close,
  };
}
