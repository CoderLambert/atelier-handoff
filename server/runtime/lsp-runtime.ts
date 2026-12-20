/**
 * @file 装配宿主 LSP 运行时与 SSE 诊断事件桥接。
 * @implementation 将 Store 项目根目录解析与 lsp.diagnostics 事件广播绑定到 LspManager，保持 server/app.ts 精简。
 * @updated 2026-12-20T08:06:00-08:00
 */
import { createLspManager, type LspManager } from '../modules/lsp/index.js';
import type { Store } from '../store.js';

export function resolveStoreProjectRoot(
  store: Pick<Store, 'get'>,
  projectId: string,
): string | null {
  try {
    return store.get('projects', projectId).path;
  } catch {
    return null;
  }
}

export function createLspRuntime(store: Pick<Store, 'get' | 'event'>): LspManager {
  return createLspManager({
    resolveProjectRoot: (projectId) => resolveStoreProjectRoot(store, projectId),
    emitDiagnostics: (event) => {
      try {
        store.event('', '', 'lsp.diagnostics', {
          projectId: event.projectId,
          path: event.path,
          errorCount: event.errorCount,
          warningCount: event.warningCount,
          diagnostics: event.diagnostics,
        });
      } catch {
        // Ignore transient event broadcast errors during shutdown.
      }
    },
  });
}
