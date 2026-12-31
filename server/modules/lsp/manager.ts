/**
 * @file 宿主统一 LSP 生命周期管理器薄装配入口。
 * @implementation 装配进程池、工作区路由与请求调度器。为运行工具核对项目根目录和同一项目活跃客户端的工作树。
 * @updated 2027-01-01T02:40:18+08:00
 */
import { pathsEqual } from '#server/infra/platform/path.js';
import { AppError } from '#shared/errors.js';
import { createLspProcessLifecyclePool } from './manager/process-lifecycle.js';
import { createLspProgressTracker } from './manager/progress-tracker.js';
import { createLspRequestDispatcher } from './manager/request-dispatch.js';
import { createLspWorkspaceRouter } from './manager/workspace-routing.js';
import type { LspManager, LspManagerOptions } from './types.js';

export function createLspManager(options: LspManagerOptions): LspManager {
  const progress = createLspProgressTracker({
    emitProgress: options.emitProgress,
    onServerStateChange: options.onServerStateChange,
    slowQueryProgressDelayMs: options.slowQueryProgressDelayMs,
  });
  const pool = createLspProcessLifecyclePool(options, progress);
  const router = createLspWorkspaceRouter(options, pool);
  const { dispatcher, cancelOxlintScans } = createLspRequestDispatcher(
    options,
    pool,
    router,
    progress,
  );

  return {
    verifyWorktree(projectId, workingDirectory) {
      if (
        !workingDirectory ||
        !pathsEqual(pool.requireProjectRoot(projectId), workingDirectory) ||
        [...pool.clients.values()].some(
          (record) =>
            record.projectId === projectId &&
            !pathsEqual(record.client.projectRoot, workingDirectory),
        )
      ) {
        throw new AppError('LSP_WORKTREE_MISMATCH', 'LSP project and run worktrees differ.', 409);
      }
    },
    getStatus: pool.getStatus,
    ...dispatcher,
    setCustomAdapters: pool.setCustomAdapters,
    getLogs: pool.getLogs,
    restartServer: pool.restartServer,
    disposeServer: pool.disposeServer,
    syncServerEnabled: pool.syncServerEnabled,
    syncServerSettings: pool.syncServerSettings,
    registerExternalReadRoots: pool.registerExternalReadRoots,
    readExternalFile: pool.readExternalFile,
    disposeProject: async (projectId) => {
      cancelOxlintScans(projectId);
      await pool.disposeProject(projectId);
    },
    disposeAll: async () => {
      cancelOxlintScans();
      await pool.disposeAll();
    },
  };
}
