/**
 * @file 宿主插件文件监听生命周期管理模块（watch/closeWatchersForPlugin/closeAllWatchers）。
 * @implementation 基于 chokidar@4 监听项目内文件与目录变更，限制单插件监听句柄配额并过滤敏感路径。
 * @updated 2026-12-28T13:02:00-08:00
 */
import { lstat } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { watch as chokidarWatch, type FSWatcher } from 'chokidar';
import { AppError } from '#shared/errors.js';
import { isSensitiveProjectParts, resolveProjectPath } from '#server/infra/attachments/files.js';
import { isPathInside } from '#server/infra/platform/path.js';
import type {
  PluginFsWatchEvent,
  PluginFsWatchHandle,
  PluginHostFsPort,
  PluginResourceScope,
} from './types.js';
import { MAX_PLUGIN_WATCHERS_PER_PLUGIN } from './fs-helpers.js';
import {
  matchesResourceScope,
  resolveProjectRoot,
  type PluginHostProjectLookup,
} from './shared.js';

export type PluginHostFsWatchOps = Pick<
  PluginHostFsPort,
  'watch' | 'closeWatchersForPlugin' | 'closeAllWatchers'
>;

export function createPluginHostFsWatchOps(
  projects: PluginHostProjectLookup,
): PluginHostFsWatchOps {
  const watchersByPlugin = new Map<string, Set<{ projectId: string; watcher: FSWatcher }>>();

  return {
    async watch(
      pluginId: string,
      projectId: string,
      relativePath: string,
      onEvent: (event: PluginFsWatchEvent) => void,
    ): Promise<PluginFsWatchHandle> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { anyType: true });
      const targetInfo = await lstat(target);
      const targetIsFile = targetInfo.isFile();

      let bucket = watchersByPlugin.get(pluginId);
      if (!bucket) {
        bucket = new Set();
        watchersByPlugin.set(pluginId, bucket);
      }
      if (bucket.size >= MAX_PLUGIN_WATCHERS_PER_PLUGIN) {
        throw new AppError(
          'PLUGIN_WATCHER_LIMIT',
          `插件「${pluginId}」已达到文件监听句柄上限（${MAX_PLUGIN_WATCHERS_PER_PLUGIN}）。`,
          429,
        );
      }

      // Reuse chokidar@4 to handle cross-platform atomic save-and-rename without losing inodes.
      const watcher = chokidarWatch(target, {
        persistent: false,
        followSymlinks: false,
        ignoreInitial: true,
        depth: 0,
        atomic: 120,
        awaitWriteFinish: { stabilityThreshold: 60, pollInterval: 20 },
        ignored: (candidatePath) => {
          if (candidatePath === target) return false;
          const relCandidate = relative(root, candidatePath);
          const candidateParts = relCandidate.split(sep).filter(Boolean);
          return (
            candidateParts.includes('.git') ||
            candidateParts.includes('node_modules') ||
            isSensitiveProjectParts(candidateParts)
          );
        },
      });

      const emitIfAllowed = (changedPath: string, eventType: 'change' | 'rename') => {
        const changedAbs = targetIsFile ? target : resolve(changedPath);
        const rel = relative(root, changedAbs);
        if (!isPathInside(root, changedAbs)) return;
        const parts = rel.split(sep).filter(Boolean);
        if (parts.length === 0 || isSensitiveProjectParts(parts)) return;
        onEvent({ eventType, path: parts.join('/') });
      };

      watcher.on('change', (changedPath) => emitIfAllowed(changedPath, 'change'));
      watcher.on('add', (changedPath) => emitIfAllowed(changedPath, 'rename'));
      watcher.on('unlink', (changedPath) => emitIfAllowed(changedPath, 'rename'));

      const entry = { projectId, watcher };
      bucket.add(entry);

      let closed = false;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        void watcher.close().catch(() => {});
        bucket?.delete(entry);
        if (bucket && bucket.size === 0 && watchersByPlugin.get(pluginId) === bucket) {
          watchersByPlugin.delete(pluginId);
        }
      };

      watcher.on('error', () => {
        cleanup();
      });

      return { close: cleanup };
    },

    closeWatchersForPlugin(pluginId: string, scope?: PluginResourceScope): void {
      const bucket = watchersByPlugin.get(pluginId);
      if (!bucket) return;
      for (const entry of [...bucket]) {
        if (!matchesResourceScope(entry.projectId, scope)) continue;
        void entry.watcher.close().catch(() => {});
        bucket.delete(entry);
      }
      if (bucket.size === 0) watchersByPlugin.delete(pluginId);
    },

    closeAllWatchers(): void {
      for (const bucket of watchersByPlugin.values()) {
        for (const entry of bucket) {
          void entry.watcher.close().catch(() => {});
        }
        bucket.clear();
      }
      watchersByPlugin.clear();
    },
  };
}
