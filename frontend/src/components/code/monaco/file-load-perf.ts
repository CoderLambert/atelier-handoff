/**
 * @file 提供零外部依赖的编辑器文件加载端到端首帧性能打点器（基于 Performance API 与有界环形缓冲）。
 * @implementation 跟踪 beginLoad -> markContentReady -> markFirstPaint（rAF）三阶段耗时，并通过 globalThis.__ATELIER_EDITOR_PERF__ 暴露最近 20 条只读样本供 DevTools 诊断。
 * @updated 2026-12-28T14:03:00-08:00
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
  readonly startedAt: number;
  contentReadyAt: number | null;
}

const DEFAULT_MAX_SAMPLES = 20;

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

  let pending: PendingLoad | null = null;
  const samples: FileLoadPerfSample[] = [];

  return {
    beginLoad(path) {
      if (!path) return;
      pending = {
        path,
        startedAt: now(),
        contentReadyAt: null,
      };
      try {
        if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
          performance.mark('atelier:editor-file-load:start');
        }
      } catch {
        /* ignore */
      }
    },

    markContentReady(path) {
      if (!pending || pending.path !== path || pending.contentReadyAt !== null) return;
      pending.contentReadyAt = now();
    },

    markFirstPaint(path) {
      if (!pending || pending.path !== path) return null;
      const finishedAt = now();
      const current = pending;
      pending = null;

      safeEmitPerformanceMeasure(
        'atelier:editor-file-load:first-paint',
        'atelier:editor-file-load:start',
        'atelier:editor-file-load:paint',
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
