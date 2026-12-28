/**
 * @file 提供零外部依赖的编辑器文件加载端到端首帧性能打点器（基于 Performance API 与有界环形缓冲）。
 * @implementation 按唯一加载键（默认路径，可传实例+项目+路径组合键）并发跟踪 beginLoad -> markContentReady -> markFirstPaint（rAF）三阶段耗时，覆盖或淘汰时自动清理孤儿 performance.mark，并通过 globalThis.__ATELIER_EDITOR_PERF__ 暴露最近 20 条只读样本。
 * @updated 2026-12-28T14:34:00-08:00
 */

export interface FileLoadPerfSample {
  readonly path: string;
  readonly contentReadyMs: number | null;
  readonly firstPaintMs: number;
  readonly recordedAt: number;
}

export interface FileLoadPerfTracker {
  beginLoad(path: string, loadKey?: string): void;
  markContentReady(loadKey: string): void;
  markFirstPaint(loadKey: string): FileLoadPerfSample | null;
  getRecentSamples(): readonly FileLoadPerfSample[];
}

export interface FileLoadPerfTrackerOptions {
  readonly maxSamples?: number;
  readonly maxPending?: number;
  readonly now?: () => number;
}

interface PendingLoad {
  readonly path: string;
  readonly markSeq: number;
  readonly startedAt: number;
  contentReadyAt: number | null;
}

const DEFAULT_MAX_SAMPLES = 20;
const DEFAULT_MAX_PENDING = 8;

function safePerformanceNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function startMarkName(markSeq: number): string {
  return `atelier:editor-file-load:start:${markSeq}`;
}

function paintMarkName(markSeq: number): string {
  return `atelier:editor-file-load:paint:${markSeq}`;
}

function clearStartMark(markSeq: number): void {
  try {
    if (typeof performance !== 'undefined' && typeof performance.clearMarks === 'function') {
      performance.clearMarks(startMarkName(markSeq));
    }
  } catch {
    /* ignore */
  }
}

function safeEmitPerformanceMeasure(name: string, startMark: string, endMark: string): void {
  if (
    typeof performance === 'undefined' ||
    typeof performance.mark !== 'function' ||
    typeof performance.measure !== 'function'
  ) {
    return;
  }
  try {
    performance.mark(endMark);
    performance.measure(name, startMark, endMark);
    performance.clearMarks?.(startMark);
    performance.clearMarks?.(endMark);
    performance.clearMeasures?.(name);
  } catch {
    /* Non-fatal: browser or test environment without matching marks. */
  }
}

export function createFileLoadPerfTracker(
  options?: FileLoadPerfTrackerOptions,
): FileLoadPerfTracker {
  const maxSamples = Math.max(1, options?.maxSamples ?? DEFAULT_MAX_SAMPLES);
  const maxPending = Math.max(1, options?.maxPending ?? DEFAULT_MAX_PENDING);
  const now = options?.now ?? safePerformanceNow;

  const pendingByKey = new Map<string, PendingLoad>();
  const samples: FileLoadPerfSample[] = [];
  let seq = 0;

  return {
    beginLoad(path, loadKey) {
      if (!path) return;
      const key = loadKey ?? path;
      seq += 1;
      const markSeq = seq;
      const existing = pendingByKey.get(key);
      if (existing) {
        pendingByKey.delete(key);
        clearStartMark(existing.markSeq);
      } else if (pendingByKey.size >= maxPending) {
        const oldestKey = pendingByKey.keys().next().value;
        if (oldestKey !== undefined) {
          const evicted = pendingByKey.get(oldestKey);
          pendingByKey.delete(oldestKey);
          if (evicted) clearStartMark(evicted.markSeq);
        }
      }
      pendingByKey.set(key, {
        path,
        markSeq,
        startedAt: now(),
        contentReadyAt: null,
      });
      try {
        if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
          performance.mark(startMarkName(markSeq));
        }
      } catch {
        /* ignore */
      }
    },

    markContentReady(loadKey) {
      const current = pendingByKey.get(loadKey);
      if (!current || current.contentReadyAt !== null) return;
      current.contentReadyAt = now();
    },

    markFirstPaint(loadKey) {
      const current = pendingByKey.get(loadKey);
      if (!current) return null;
      const finishedAt = now();
      pendingByKey.delete(loadKey);

      safeEmitPerformanceMeasure(
        'atelier:editor-file-load:first-paint',
        startMarkName(current.markSeq),
        paintMarkName(current.markSeq),
      );

      const sample: FileLoadPerfSample = {
        path: current.path,
        contentReadyMs:
          current.contentReadyAt !== null
            ? Number((current.contentReadyAt - current.startedAt).toFixed(2))
            : null,
        firstPaintMs: Number((finishedAt - current.startedAt).toFixed(2)),
        recordedAt: Date.now(),
      };
      samples.push(sample);
      if (samples.length > maxSamples) {
        samples.splice(0, samples.length - maxSamples);
      }
      return sample;
    },

    getRecentSamples() {
      return [...samples];
    },
  };
}

export const editorFileLoadPerf = createFileLoadPerfTracker();

if (typeof globalThis !== 'undefined') {
  Object.defineProperty(globalThis, '__ATELIER_EDITOR_PERF__', {
    configurable: true,
    enumerable: false,
    value: Object.freeze({
      getRecentSamples: () => editorFileLoadPerf.getRecentSamples(),
    }),
  });
}
