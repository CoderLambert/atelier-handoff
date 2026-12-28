/**
 * @file 提供零外部依赖的编辑器文件加载端到端首帧性能打点器（基于 Performance API 与有界环形缓冲）。
 * @implementation 按路径并发跟踪 beginLoad -> markContentReady -> markFirstPaint（rAF）三阶段耗时以支持分屏多窗格，并通过 globalThis.__ATELIER_EDITOR_PERF__ 暴露最近 20 条只读样本供 DevTools 诊断。
 * @updated 2026-12-28T14:12:00-08:00
 */

export interface FileLoadPerfSample {
  readonly path: string;
  readonly contentReadyMs: number | null;
  readonly firstPaintMs: number;
  readonly recordedAt: number;
}

export interface FileLoadPerfTracker {
  beginLoad(path: string): void;
  markContentReady(path: string): void;
  markFirstPaint(path: string): FileLoadPerfSample | null;
  getRecentSamples(): readonly FileLoadPerfSample[];
}

export interface FileLoadPerfTrackerOptions {
  readonly maxSamples?: number;
  readonly now?: () => number;
}

interface PendingLoad {
  readonly path: string;
  readonly markSeq: number;
  readonly startedAt: number;
  contentReadyAt: number | null;
}

const DEFAULT_MAX_SAMPLES = 20;
const MAX_PENDING_LOADS = 8;

function safePerformanceNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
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
  const now = options?.now ?? safePerformanceNow;

  const pendingByPath = new Map<string, PendingLoad>();
  const samples: FileLoadPerfSample[] = [];
  let seq = 0;

  return {
    beginLoad(path) {
      if (!path) return;
      seq += 1;
      const markSeq = seq;
      if (pendingByPath.has(path)) {
        pendingByPath.delete(path);
      } else if (pendingByPath.size >= MAX_PENDING_LOADS) {
        const oldestPath = pendingByPath.keys().next().value;
        if (oldestPath !== undefined) pendingByPath.delete(oldestPath);
      }
      pendingByPath.set(path, {
        path,
        markSeq,
        startedAt: now(),
        contentReadyAt: null,
      });
      try {
        if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
          performance.mark(`atelier:editor-file-load:start:${markSeq}`);
        }
      } catch {
        /* ignore */
      }
    },

    markContentReady(path) {
      const current = pendingByPath.get(path);
      if (!current || current.contentReadyAt !== null) return;
      current.contentReadyAt = now();
    },

    markFirstPaint(path) {
      const current = pendingByPath.get(path);
      if (!current) return null;
      const finishedAt = now();
      pendingByPath.delete(path);

      safeEmitPerformanceMeasure(
        'atelier:editor-file-load:first-paint',
        `atelier:editor-file-load:start:${current.markSeq}`,
        `atelier:editor-file-load:paint:${current.markSeq}`,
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
