/**
 * @file 宿主统一 LSP 生命周期管理器薄装配入口。
 * @implementation 组合 server/modules/lsp/manager/{progress-tracker,process-lifecycle,workspace-routing,request-dispatch} 四个子模块，对外保持 createLspManager 签名与行为完全兼容。
 * @updated 2026-12-26T02:35:00-06:00
 */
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
