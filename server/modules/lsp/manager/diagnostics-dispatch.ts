/**
 * @file LSP 管理器诊断查询与多后端聚合调度器。
 * @implementation 负责按单文件或全项目聚合多后端诊断分桶结果、按严重级别过滤与分页截断。
 * @updated 2026-12-27T10:21:00-08:00
 */
import type { LspDiagnostic, LspDiagnosticsListResponse } from '#shared/lsp/index.js';
import { isAstDryRunVirtualPath } from '../aggregation.js';
import type { LspManager } from '../types.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

const DEFAULT_DIAGNOSTICS_LIMIT = 50;
const MAX_DIAGNOSTICS_LIMIT = 200;

export type LspDiagnosticsDispatcher = Pick<
  LspManager,
  'getDiagnostics' | 'checkVirtualDocumentDiagnostics'
>;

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
        if (isAstDryRunVirtualPath(normalizedRelative)) {
          return {
            projectId,
            path: normalizedPath,
            total: 0,
            truncated: false,
            diagnostics: [],
          };
        }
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
        }
        collected = [...pool.diagnosticBuckets.getMergedForProject(projectId)];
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

    async checkVirtualDocumentDiagnostics(projectId, opts): Promise<readonly LspDiagnostic[]> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath } = await router.resolveSafeFile(projectRoot, opts.filePath);
      opts.signal?.throwIfAborted();
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
      );
      const tsClients = activeClients.filter((client) => client.serverId === 'typescript');
      if (tsClients.length === 0) return [];
      const collected: LspDiagnostic[] = [];
      for (const client of tsClients) {
        try {
          await client.syncDocument(opts.virtualPath, opts.content, 1);
          const list = await client.waitForDiagnostics(
            opts.virtualPath,
            opts.waitMs ?? 2_000,
            opts.signal,
          );
          collected.push(...list);
        } finally {
          await client.closeDocument(opts.virtualPath).catch(() => undefined);
        }
      }
      return collected;
    },
  };
}
