/**
 * @file LSP 管理器代码导航、悬停、符号与颜色查询调度器。
 * @implementation 负责多后端 definition/typeDefinition/implementation/references 合并去重、慢查询进度包装、hover 800ms 限时合并与文档高亮/符号/颜色调度。
 * @updated 2026-12-26T00:50:00-08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  LspColorInformation,
  LspDocumentHighlight,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
} from '#shared/lsp/index.js';
import { dedupeLocations } from '../aggregation.js';
import { mergeHoverResults } from '../completion.js';
import type { LspBackendClient, LspManager, LspNavigationCapability } from '../types.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspProgressTracker } from './progress-tracker.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

const DEFAULT_HOVER_TIMEOUT_MS = 800;

export type LspNavigationDispatcher = Pick<
  LspManager,
  | 'getDefinition'
  | 'getTypeDefinition'
  | 'getImplementation'
  | 'getDocumentHighlights'
  | 'getReferences'
  | 'getHover'
  | 'getDocumentSymbols'
  | 'getDocumentColors'
>;

export function createLspNavigationDispatcher(
  pool: LspProcessLifecyclePool,
  router: LspWorkspaceRouter,
  progress: LspProgressTracker,
): LspNavigationDispatcher {
  const queryMergedLocations = async (
    projectId: string,
    relativePath: string,
    capability: LspNavigationCapability,
    signal: AbortSignal | undefined,
    query: (
      client: LspBackendClient,
      normalizedRelative: string,
    ) => Promise<readonly LspLocation[]> | null,
  ): Promise<readonly LspLocation[]> => {
    const projectRoot = pool.requireProjectRoot(projectId);
    const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
      projectRoot,
      relativePath,
    );
    const activeClients = await router.getClientsForNavigation(
      projectId,
      projectRoot,
      absolutePath,
      capability,
    );
    const tasks: Array<Promise<readonly LspLocation[]>> = [];
    for (const client of activeClients) {
      const task = query(client, normalizedRelative);
      if (task) tasks.push(task);
    }
    if (tasks.length === 0) return [];
    if (tasks.length === 1 && tasks[0]) return tasks[0];
    const settled = await Promise.allSettled(tasks);
    for (const r of settled) {
      if (r.status === 'rejected' && signal?.aborted) throw r.reason;
    }
    return dedupeLocations(
      settled
        .filter(
          (r): r is PromiseFulfilledResult<readonly LspLocation[]> => r.status === 'fulfilled',
        )
        .map((r) => r.value),
    );
  };

  return {
    async getDefinition(
      projectId,
      relativePath,
      line,
      column,
      signal,
    ): Promise<readonly LspLocation[]> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const activeClients = await router.getClientsForNavigation(
        projectId,
        projectRoot,
        absolutePath,
        'definition',
      );
      if (activeClients.length === 0) return [];
      const primaryServerId = activeClients[0]?.serverId ?? 'lsp';
      return progress.withSlowQueryProgress(
        projectId,
        primaryServerId,
        'Finding definition',
        async () => {
          if (activeClients.length === 1) {
            const single = activeClients[0];
            return single ? single.getDefinition(normalizedRelative, line, column, signal) : [];
          }
          const settled = await Promise.allSettled(
            activeClients.map((client) =>
              client.getDefinition(normalizedRelative, line, column, signal),
            ),
          );
          for (const r of settled) {
            if (r.status === 'rejected' && signal?.aborted) throw r.reason;
          }
          return dedupeLocations(
            settled
              .filter(
                (r): r is PromiseFulfilledResult<readonly LspLocation[]> =>
                  r.status === 'fulfilled',
              )
              .map((r) => r.value),
          );
        },
      );
    },

    async getTypeDefinition(
      projectId,
      relativePath,
      line,
      column,
      signal,
    ): Promise<readonly LspLocation[]> {
      return queryMergedLocations(
        projectId,
        relativePath,
        'typeDefinition',
        signal,
        (client, rel) =>
          client.getTypeDefinition ? client.getTypeDefinition(rel, line, column, signal) : null,
      );
    },

    async getImplementation(
      projectId,
      relativePath,
      line,
      column,
      signal,
    ): Promise<readonly LspLocation[]> {
      return queryMergedLocations(
        projectId,
        relativePath,
        'implementation',
        signal,
        (client, rel) =>
          client.getImplementation ? client.getImplementation(rel, line, column, signal) : null,
      );
    },

    async getDocumentHighlights(
      projectId,
      relativePath,
      line,
      column,
      signal,
    ): Promise<readonly LspDocumentHighlight[]> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
      );
      for (const client of activeClients) {
        if (signal?.aborted)
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        if (typeof client.getDocumentHighlights !== 'function') continue;
        try {
          const highlights = await client.getDocumentHighlights(
            normalizedRelative,
            line,
            column,
            signal,
          );
          if (highlights.length > 0) return highlights;
        } catch (err) {
          if (signal?.aborted) throw err;
        }
      }
      return [];
    },

    async getReferences(
      projectId,
      relativePath,
      line,
      column,
      includeDeclaration = true,
      signal,
    ): Promise<readonly LspLocation[]> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const activeClients = await router.getClientsForNavigation(
        projectId,
        projectRoot,
        absolutePath,
        'references',
      );
      if (activeClients.length === 0) return [];
      const primaryServerId = activeClients[0]?.serverId ?? 'lsp';
      return progress.withSlowQueryProgress(
        projectId,
        primaryServerId,
        'Finding references',
        async () => {
          if (activeClients.length === 1) {
            const single = activeClients[0];
            return single
              ? single.getReferences(normalizedRelative, line, column, includeDeclaration, signal)
              : [];
          }
          const settled = await Promise.allSettled(
            activeClients.map((client) =>
              client.getReferences(normalizedRelative, line, column, includeDeclaration, signal),
            ),
          );
          for (const r of settled) {
            if (r.status === 'rejected' && signal?.aborted) throw r.reason;
          }
          return dedupeLocations(
            settled
              .filter(
                (r): r is PromiseFulfilledResult<readonly LspLocation[]> =>
                  r.status === 'fulfilled',
              )
              .map((r) => r.value),
          );
        },
      );
    },

    async getHover(projectId, relativePath, line, column, signal): Promise<LspHoverResult | null> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
      );
      if (activeClients.length === 0) return null;
      if (activeClients.length === 1) {
        const single = activeClients[0];
        return single ? single.getHover(normalizedRelative, line, column, signal) : null;
      }
      const timeoutCtrl = new AbortController();
      const timer = setTimeout(() => timeoutCtrl.abort(), DEFAULT_HOVER_TIMEOUT_MS);
      timer.unref?.();
      const onExternalAbort = () => timeoutCtrl.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });
      try {
        const settled = await Promise.allSettled(
          activeClients.map((client) =>
            client.getHover(normalizedRelative, line, column, timeoutCtrl.signal),
          ),
        );
        return mergeHoverResults(settled.map((r) => (r.status === 'fulfilled' ? r.value : null)));
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onExternalAbort);
      }
    },

    async getDocumentSymbols(
      projectId,
      relativePath,
      signal,
    ): Promise<readonly LspDocumentSymbol[]> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
      );
      for (const client of activeClients) {
        if (!client.getDocumentSymbols) continue;
        const symbols = await client.getDocumentSymbols(normalizedRelative, signal).catch(() => []);
        if (symbols.length > 0) return symbols;
      }
      return [];
    },

    async getDocumentColors(
      projectId,
      relativePath,
      signal,
    ): Promise<readonly LspColorInformation[]> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
      );
      const candidates = activeClients.filter(
        (
          client,
        ): client is LspBackendClient & {
          getDocumentColors: NonNullable<LspBackendClient['getDocumentColors']>;
        } => typeof client.getDocumentColors === 'function',
      );
      if (candidates.length === 0) return [];
      const lists = await Promise.all(
        candidates.map((client) =>
          client
            .getDocumentColors(normalizedRelative, signal)
            .catch(() => [] as readonly LspColorInformation[]),
        ),
      );
      return lists.flat();
    },
  };
}
