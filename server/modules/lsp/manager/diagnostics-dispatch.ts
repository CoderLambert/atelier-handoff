/**
 * @file LSP 管理器诊断查询、Oxlint 全仓扫描分桶与多后端聚合调度器。
 * @implementation 聚合多后端诊断与 Oxlint 扫描分桶，按需核对文件版本和服务结算状态后筛选与分页，不改变编辑器默认响应。
 * @updated 2027-01-01T02:40:18+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  LspDiagnostic,
  LspDiagnosticsListResponse,
  LspOxlintClearResponse,
  LspOxlintScanResponse,
} from '#shared/lsp/index.js';
import {
  OXLINT_LIVE_SERVER_ID,
  OXLINT_WORKSPACE_BUCKET_ID,
  isAstDryRunVirtualPath,
} from '../aggregation.js';
import { runOxlintWorkspaceScan } from '../oxlint-workspace-scan.js';
import type { LspManager, LspManagerOptions } from '../types.js';
import { diagnosticEvidence } from './interop/freshness.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

const DEFAULT_DIAGNOSTICS_LIMIT = 50;
const MAX_DIAGNOSTICS_LIMIT = 2000;

export type LspDiagnosticsDispatcher = Pick<
  LspManager,
  | 'getDiagnostics'
  | 'scanOxlintWorkspace'
  | 'clearOxlintWorkspace'
  | 'checkVirtualDocumentDiagnostics'
> & {
  readonly cancelOxlintScans: (projectId?: string) => void;
};

export function createLspDiagnosticsDispatcher(
  options: LspManagerOptions,
  pool: LspProcessLifecyclePool,
  router: LspWorkspaceRouter,
): LspDiagnosticsDispatcher {
  const emitDiagnostics = options.emitDiagnostics ?? (() => undefined);
  const scanGenerations = new Map<string, number>();
  const activeScanControllers = new Map<string, AbortController>();

  const bumpScanGeneration = (projectId: string): number => {
    const next = (scanGenerations.get(projectId) ?? 0) + 1;
    scanGenerations.set(projectId, next);
    const prevAc = activeScanControllers.get(projectId);
    if (prevAc) {
      activeScanControllers.delete(projectId);
      prevAc.abort();
    }
    return next;
  };

  const cancelOxlintScans = (projectId?: string): void => {
    if (projectId !== undefined) {
      bumpScanGeneration(projectId);
      return;
    }
    for (const pid of new Set([...scanGenerations.keys(), ...activeScanControllers.keys()])) {
      bumpScanGeneration(pid);
    }
  };

  return {
    cancelOxlintScans,
    async getDiagnostics(projectId, query = {}): Promise<LspDiagnosticsListResponse> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const severity = query.severity ?? 'all';
      const limit = Math.max(
        1,
        Math.min(MAX_DIAGNOSTICS_LIMIT, Math.trunc(query.limit ?? DEFAULT_DIAGNOSTICS_LIMIT)),
      );

      let collected: LspDiagnostic[] = [];
      let normalizedPath: string | undefined;
      let evidence: Awaited<ReturnType<typeof diagnosticEvidence>> | undefined;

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
          if (query.includeFreshness) {
            evidence = await diagnosticEvidence(
              projectRoot,
              normalizedRelative,
              activeClients,
              settled,
              query.expectedContentVersion,
            );
            query.signal?.throwIfAborted();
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
        ...evidence,
        total: filtered.length,
        truncated,
        diagnostics: filtered.slice(0, limit),
      };
    },

    async scanOxlintWorkspace(projectId, scanOpts = {}): Promise<LspOxlintScanResponse> {
      const projectRoot = pool.requireProjectRoot(projectId);
      scanOpts.signal?.throwIfAborted();

      const myGeneration = bumpScanGeneration(projectId);
      const scanAc = new AbortController();
      activeScanControllers.set(projectId, scanAc);
      const onCallerAbort = () => scanAc.abort();
      scanOpts.signal?.addEventListener('abort', onCallerAbort, { once: true });

      const oxlintSettings = options.getServerSettings?.(projectId, OXLINT_LIVE_SERVER_ID);
      let scan;
      try {
        scan = await runOxlintWorkspaceScan({
          projectRoot,
          ...(options.dataDir ? { dataDir: options.dataDir } : {}),
          ...(oxlintSettings ? { settings: oxlintSettings } : {}),
          signal: scanAc.signal,
        });
      } finally {
        scanOpts.signal?.removeEventListener('abort', onCallerAbort);
        if (activeScanControllers.get(projectId) === scanAc) {
          activeScanControllers.delete(projectId);
        }
      }

      if (scanGenerations.get(projectId) !== myGeneration || scanAc.signal.aborted) {
        throw new AppError('ABORTED', 'Oxlint 全仓扫描已取消。', 499);
      }

      const liveOxlintPaths = pool.diagnosticBuckets.getLiveOwnedPaths(
        projectId,
        OXLINT_LIVE_SERVER_ID,
      );
      const events = pool.diagnosticBuckets.replaceServerBuckets(
        projectId,
        OXLINT_WORKSPACE_BUCKET_ID,
        scan.byPath,
        liveOxlintPaths,
      );
      for (const event of events) {
        emitDiagnostics(event);
      }

      return {
        projectId,
        totalFiles: scan.totalFiles,
        errorCount: scan.errorCount,
        warningCount: scan.warningCount,
        diagnosticCount: scan.diagnostics.length,
        durationMs: scan.durationMs,
        diagnostics: [...scan.diagnostics],
      };
    },

    clearOxlintWorkspace(projectId): LspOxlintClearResponse {
      pool.requireProjectRoot(projectId);
      bumpScanGeneration(projectId);
      const events = pool.diagnosticBuckets.clearServer(projectId, OXLINT_WORKSPACE_BUCKET_ID);
      for (const event of events) {
        emitDiagnostics(event);
      }
      return {
        projectId,
        clearedFiles: events.length,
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
