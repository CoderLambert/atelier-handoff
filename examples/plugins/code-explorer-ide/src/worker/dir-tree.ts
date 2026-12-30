/**
 * @file 提供 Code Explorer IDE Worker 端有界广度优先递归目录树加载逻辑（用于一键展开全部目录）。
 * @implementation 复用 workspace-ops 的路径越界校验、排序与忽略目录集合，通过 8 路并发 BFS 批量返回目录条目与展开路径，并受 maxDirs/maxDepth 预算保护。
 * @updated 2026-12-27T10:45:00-06:00
 */
import type { WorkerHostBridge } from '@atelier/plugin-sdk/worker';
import {
  IGNORED_DIRS,
  normalizeRelativePath,
  sortDirEntries,
  type HostDirEntry,
} from './workspace-ops.js';

export const DEFAULT_MAX_EXPAND_DIRS = 500;
export const MAX_EXPAND_DIRS_LIMIT = 2000;
export const DEFAULT_MAX_EXPAND_DEPTH = 20;
export const MAX_EXPAND_DEPTH_LIMIT = 50;

const BFS_CONCURRENCY = 8;

export type DirTreeHostBridge = Pick<WorkerHostBridge, 'hostCall'>;

export interface ListDirTreeResult {
  readonly dir: string;
  readonly dirs: Record<string, HostDirEntry[]>;
  readonly expandedPaths: string[];
  readonly truncated: boolean;
  readonly dirCount: number;
}

interface QueueItem {
  readonly path: string;
  readonly depth: number;
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return fallback;
  if (typeof raw === 'string' && raw.trim() === '') return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

function isSafeEntryName(name: string): boolean {
  return (
    name.length > 0 && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\\')
  );
}

export async function listDirTree(
  bridge: DirTreeHostBridge,
  options: Record<string, unknown>,
): Promise<ListDirTreeResult> {
  const rawDir = typeof options.dir === 'string' ? options.dir.trim() : '';
  const rootDir = rawDir ? normalizeRelativePath(rawDir, 'dir') : '';
  const maxDirs = clampInt(options.maxDirs, DEFAULT_MAX_EXPAND_DIRS, 1, MAX_EXPAND_DIRS_LIMIT);
  const maxDepth = clampInt(options.maxDepth, DEFAULT_MAX_EXPAND_DEPTH, 1, MAX_EXPAND_DEPTH_LIMIT);

  const dirs: Record<string, HostDirEntry[]> = {};
  const expandedPaths: string[] = [];
  const visited = new Set<string>([rootDir]);
  const queue: QueueItem[] = [{ path: rootDir, depth: 0 }];
  let truncated = false;

  while (queue.length > 0 && expandedPaths.length < maxDirs) {
    const remainingBudget = maxDirs - expandedPaths.length;
    const batchSize = Math.min(BFS_CONCURRENCY, remainingBudget, queue.length);
    const batch = queue.splice(0, batchSize);

    const results = await Promise.all(
      batch.map(async (item) => {
        try {
          const rawEntries = await bridge.hostCall<HostDirEntry[]>('fs', 'readdir', {
            path: item.path,
          });
          return { item, entries: rawEntries, err: null as unknown };
        } catch (err) {
          return { item, entries: null as HostDirEntry[] | null, err };
        }
      }),
    );

    for (const { item, entries, err } of results) {
      if (err) {
        if (item.path === rootDir) {
          throw err instanceof Error ? err : new Error(String(err));
        }
        continue;
      }

      const sorted = sortDirEntries(entries).filter((entry) => entry?.name !== '.git');
      dirs[item.path] = sorted;
      expandedPaths.push(item.path);

      if (item.depth >= maxDepth) {
        const hasDeeperDir = sorted.some((entry) => {
          const name = String(entry?.name || '');
          const isDir = Boolean(entry?.isDirectory || entry?.kind === 'directory');
          return isDir && isSafeEntryName(name) && !IGNORED_DIRS.has(name);
        });
        if (hasDeeperDir) {
          truncated = true;
        }
        continue;
      }

      for (const entry of sorted) {
        const name = String(entry?.name || '');
        if (!isSafeEntryName(name)) continue;
        const isDir = Boolean(entry?.isDirectory || entry?.kind === 'directory');
        if (!isDir || IGNORED_DIRS.has(name)) continue;

        const childPath = item.path ? `${item.path}/${name}` : name;
        if (visited.has(childPath)) continue;

        if (expandedPaths.length + queue.length >= maxDirs) {
          truncated = true;
          continue;
        }
        visited.add(childPath);
        queue.push({ path: childPath, depth: item.depth + 1 });
      }
    }
  }

  if (!truncated && queue.length > 0) {
    truncated = true;
  }

  return {
    dir: rootDir,
    dirs,
    expandedPaths,
    truncated,
    dirCount: expandedPaths.length,
  };
}
