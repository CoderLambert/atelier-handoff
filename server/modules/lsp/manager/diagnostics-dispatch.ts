/**
 * @file LSP 管理器诊断查询与多后端聚合调度器。
 * @implementation 负责按单文件或全项目聚合多后端诊断分桶结果、按严重级别过滤与分页截断。
 * @updated 2026-12-26T00:50:00-08:00
 */
import type { LspDiagnostic, LspDiagnosticsListResponse } from '#shared/lsp/index.js';
import type { LspManager } from '../types.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

const DEFAULT_DIAGNOSTICS_LIMIT = 50;
const MAX_DIAGNOSTICS_LIMIT = 200;

export type LspDiagnosticsDispatcher = Pick<LspManager, 'getDiagnostics'>;

export function createLspDiagnosticsDispatcher(
  pool: LspProcessLifecyclePool,
  router: LspWorkspaceRouter,
): LspDiagnosticsDispatcher {
  return {
    async getDiagnostics(projectId, query = {}): Promise<LspDiagnosticsListResponse> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const severity = query.severity ?? 'all';
      const limit = Math.max(
        1,
        Math.min(MAX_DIAGNOSTICS_LIMIT, Math.trunc(query.limit ?? DEFAULT_DIAGNOSTICS_LIMIT)),
      );

      let collected: LspDiagnostic[] = [];
      let normalizedPath: string | undefined;

      if (query.path) {
        const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
          projectRoot,
          query.path,
        );
        normalizedPath = normalizedRelative;
        query.signal?.throwIfAborted();
        const activeClients = await router.getOrSpawnClientsForPath(
          projectId,
          projectRoot,
          absolutePath,
        );
        if (activeClients.length > 0) {
          const settled = await Promise.allSettled(
            activeClients.map(async (client) => {
              const list = await client.waitForDiagnostics(
                normalizedRelative,
                query.waitMs ?? 3_000,
                query.signal,
              );
              pool.diagnosticBuckets.setBucket(
                projectId,
                normalizedRelative,
                client.serverId,
                list,
              );
              return list;
            }),
          );
          for (const result of settled) {
            if (result.status === 'rejected' && query.signal?.aborted) {
              throw result.reason;
            }
          }
          collected = [...pool.diagnosticBuckets.getMergedForFile(projectId, normalizedRelative)];
        }
      } else {
        for (const rec of pool.clients.values()) {
          if (rec.projectId !== projectId) continue;
          rec.lastActivityAt = Date.now();
          for (const item of rec.client.getDiagnostics()) {
            collected.push({
              ...item,
              serverId: item.serverId ?? rec.client.serverId,
              source: item.source ?? rec.client.serverId,
            });
          }
        }
      }

      const filtered =
        severity === 'all' ? collected : collected.filter((item) => item.severity === severity);
      const truncated = filtered.length > limit;
      return {
        projectId,
        ...(normalizedPath ? { path: normalizedPath } : {}),
        total: filtered.length,
        truncated,
        diagnostics: filtered.slice(0, limit),
      };
    },
  };
}
