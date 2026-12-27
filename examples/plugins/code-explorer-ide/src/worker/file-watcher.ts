/**
 * @file examples/plugins/code-explorer-ide/src/worker/file-watcher.ts
 * @implementation Code Explorer IDE 工作区目录监听协调、去抖汇总与变更事件发射。
 * @updated 2026-12-26
 */

import { bridge } from './state.js';

const MAX_WATCHED_DIRS = 12;
export const watchedFileSet = new Set<string>();
export const activeDirWatchers = new Map<string, string>();
export const pendingWatchChanges = new Map<string, 'rename' | 'change'>();
let watchFlushTimer: ReturnType<typeof setTimeout> | null = null;
let watchGeneration = 0;
let watchReconcileChain: Promise<unknown> = Promise.resolve();

export function normalizeWatchedRelPath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

export function parentDirOf(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(0, idx) : '';
}

export function scheduleFlushWatchChanges(): void {
  if (watchFlushTimer) return;
  watchFlushTimer = setTimeout(() => {
    watchFlushTimer = null;
    if (pendingWatchChanges.size === 0) return;
    const changes = Array.from(pendingWatchChanges.entries()).map(([path, eventType]) => ({
      path,
      eventType,
    }));
    pendingWatchChanges.clear();
    bridge.emitEvent('workspace.filesChanged', { changes });
  }, 120);
}

export async function runReconcileWatchedFiles(
  rawPaths: unknown,
  generation: number,
): Promise<{ watchedFiles: number; watchedDirs: number }> {
  if (generation !== watchGeneration) {
    return {
      watchedFiles: watchedFileSet.size,
      watchedDirs: activeDirWatchers.size,
    };
  }
  watchedFileSet.clear();
  const neededDirs = new Set<string>();
  if (Array.isArray(rawPaths)) {
    for (const raw of rawPaths) {
      const norm = normalizeWatchedRelPath(raw);
      if (!norm) continue;
      watchedFileSet.add(norm);
      if (neededDirs.size < MAX_WATCHED_DIRS) {
        neededDirs.add(parentDirOf(norm));
      }
    }
  }

  for (const [dir, subId] of Array.from(activeDirWatchers.entries())) {
    if (!neededDirs.has(dir)) {
      activeDirWatchers.delete(dir);
      try {
        await bridge.hostCall('fs', 'unwatch', { subscriptionId: subId });
      } catch {
        // Ignore already-closed watcher handles.
      }
    }
  }

  for (const dir of neededDirs) {
    if (generation !== watchGeneration) break;
    if (activeDirWatchers.has(dir)) continue;
    try {
      const res = await bridge.hostCall<{ subscriptionId?: string }>('fs', 'watch', { path: dir });
      if (res && typeof res.subscriptionId === 'string') {
        if (generation !== watchGeneration) {
          try {
            await bridge.hostCall('fs', 'unwatch', { subscriptionId: res.subscriptionId });
          } catch {
            // Ignore cleanup failure on superseded watch handle.
          }
          break;
        }
        activeDirWatchers.set(dir, res.subscriptionId);
      }
    } catch {
      // Directory may not exist yet or watcher quota reached; ignore gracefully.
    }
  }

  return {
    watchedFiles: watchedFileSet.size,
    watchedDirs: activeDirWatchers.size,
  };
}

export function reconcileWatchedFiles(
  rawPaths: unknown,
): Promise<{ watchedFiles: number; watchedDirs: number }> {
  const generation = ++watchGeneration;
  const task = watchReconcileChain.then(
    () => runReconcileWatchedFiles(rawPaths, generation),
    () => runReconcileWatchedFiles(rawPaths, generation),
  );
  watchReconcileChain = task.catch(() => {});
  return task;
}
