/**
 * @file 实现波次设计文档 / ADR 的 chokidar 防抖文件监听与漂移告警通知器（只发信号、绝不自动派发）。
 * @implementation 基于 chokidar@4 监听设计文档以兼容跨平台原子写入重命名编辑器，经 resolveSafeDesignDocRelativePath 防路径越界，防抖调用 computeDesignDocDiffPlan 并按 diffExcerpt 去重，仅通过回调发出只读漂移事件。
 * @updated 2026-12-26T18:15:00-08:00
 */
import { watch as chokidarWatch, type FSWatcher } from 'chokidar';
import { join } from 'node:path';
import type {
  BranchTaskCard,
  DesignDocWatchEvent,
  DesignDocWatchState,
  PlanDesignDocDiffResponse,
} from '#shared/branch-orchestration/index.js';
import { computeDesignDocDiffPlan, resolveSafeDesignDocRelativePath } from './diff.js';

export const DEFAULT_DESIGN_DOC_WATCH_DEBOUNCE_MS = 1_500;

export interface WatchWaveDesignDocInput {
  readonly waveId: string;
  readonly repoPath: string;
  readonly baseCommit: string;
  readonly designDocPath: string;
  readonly getTasks: () => readonly BranchTaskCard[];
}

export interface DesignDocWatcherOptions {
  readonly debounceMs?: number;
  readonly onDriftDetected?: (event: DesignDocWatchEvent) => void;
  readonly onError?: (waveId: string, error: unknown) => void;
  readonly computeDiff?: typeof computeDesignDocDiffPlan;
  readonly now?: () => string;
}

interface ActiveWatchEntry {
  readonly waveId: string;
  readonly repoPath: string;
  readonly baseCommit: string;
  readonly relPath: string;
  readonly getTasks: () => readonly BranchTaskCard[];
  readonly fsWatcher: FSWatcher;
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
  pendingRerun: boolean;
  closed: boolean;
  lastDiffExcerpt: string | null;
  lastCheckedAt: string | null;
  lastEvent: DesignDocWatchEvent | null;
}

export function createDesignDocWatcher(options: DesignDocWatcherOptions = {}) {
  const debounceMs = options.debounceMs ?? DEFAULT_DESIGN_DOC_WATCH_DEBOUNCE_MS;
  const computeDiff = options.computeDiff ?? computeDesignDocDiffPlan;
  const now = options.now ?? (() => new Date().toISOString());
  const entries = new Map<string, ActiveWatchEntry>();

  async function evaluateEntry(entry: ActiveWatchEntry): Promise<DesignDocWatchEvent | null> {
    if (entry.closed) return null;
    if (entry.running) {
      entry.pendingRerun = true;
      return null;
    }
    entry.running = true;
    try {
      const plan: PlanDesignDocDiffResponse = await computeDiff({
        repoPath: entry.repoPath,
        baseCommit: entry.baseCommit,
        designDocPath: entry.relPath,
        tasks: entry.getTasks(),
      });
      if (entry.closed) return null;
      const checkedAt = now();
      entry.lastCheckedAt = checkedAt;

      if (!plan.hasChanges) {
        entry.lastDiffExcerpt = null;
        return null;
      }

      if (entry.lastDiffExcerpt === plan.diffExcerpt) {
        return null;
      }
      entry.lastDiffExcerpt = plan.diffExcerpt;

      const event: DesignDocWatchEvent = {
        waveId: entry.waveId,
        designDocPath: plan.designDocPath,
        hasChanges: true,
        diffSummary: plan.diffSummary,
        diffExcerpt: plan.diffExcerpt,
        affectedTaskIds: plan.drafts.map((draft) => draft.taskId),
        detectedAt: checkedAt,
      };
      entry.lastEvent = event;
      options.onDriftDetected?.(event);
      return event;
    } catch (error) {
      if (!entry.closed) {
        options.onError?.(entry.waveId, error);
      }
      return null;
    } finally {
      entry.running = false;
      if (entry.pendingRerun && !entry.closed) {
        entry.pendingRerun = false;
        scheduleEvaluation(entry);
      }
    }
  }

  function scheduleEvaluation(entry: ActiveWatchEntry): void {
    if (entry.closed) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    entry.timer = setTimeout(() => {
      entry.timer = null;
      void evaluateEntry(entry);
    }, debounceMs);
  }

  function unwatchWave(waveId: string): boolean {
    const existing = entries.get(waveId);
    if (!existing) return false;
    existing.closed = true;
    if (existing.timer) {
      clearTimeout(existing.timer);
      existing.timer = null;
    }
    void existing.fsWatcher.close().catch(() => undefined);
    entries.delete(waveId);
    return true;
  }

  function watchWave(input: WatchWaveDesignDocInput): DesignDocWatchState {
    const relPath = resolveSafeDesignDocRelativePath(input.repoPath, input.designDocPath);
    unwatchWave(input.waveId);

    const absTarget = join(input.repoPath, relPath);
    const fsWatcher = chokidarWatch(absTarget, {
      ignoreInitial: true,
      persistent: false,
      awaitWriteFinish: false,
    });

    const entry: ActiveWatchEntry = {
      waveId: input.waveId,
      repoPath: input.repoPath,
      baseCommit: input.baseCommit,
      relPath,
      getTasks: input.getTasks,
      fsWatcher,
      timer: null,
      running: false,
      pendingRerun: false,
      closed: false,
      lastDiffExcerpt: null,
      lastCheckedAt: null,
      lastEvent: null,
    };

    const onFileChange = () => scheduleEvaluation(entry);
    fsWatcher.on('change', onFileChange);
    fsWatcher.on('add', onFileChange);
    fsWatcher.on('unlink', onFileChange);
    fsWatcher.on('error', (error) => {
      if (!entry.closed) {
        options.onError?.(input.waveId, error);
      }
    });

    entries.set(input.waveId, entry);
    return {
      waveId: entry.waveId,
      designDocPath: entry.relPath,
      watching: true,
      lastCheckedAt: entry.lastCheckedAt,
      lastEvent: entry.lastEvent,
    };
  }

  async function checkNow(waveId: string): Promise<DesignDocWatchEvent | null> {
    const entry = entries.get(waveId);
    if (!entry) return null;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    return evaluateEntry(entry);
  }

  function getState(waveId: string): DesignDocWatchState | null {
    const entry = entries.get(waveId);
    if (!entry) return null;
    return {
      waveId: entry.waveId,
      designDocPath: entry.relPath,
      watching: !entry.closed,
      lastCheckedAt: entry.lastCheckedAt,
      lastEvent: entry.lastEvent,
    };
  }

  function close(): void {
    for (const waveId of Array.from(entries.keys())) {
      unwatchWave(waveId);
    }
  }

  return {
    watchWave,
    unwatchWave,
    checkNow,
    getState,
    close,
  };
}

export type DesignDocWatcher = ReturnType<typeof createDesignDocWatcher>;
