/**
 * @file LSP 管理器多后端请求调度与结果聚合模块。
 * @implementation 封装诊断分桶查询、导航位置合并去重、文档高亮取消透传、多后端悬停合并、双水位超时补全、Quick Fix 按区间命中精准路由、命令执行、重命名、文档同步与格式化调度。
 * @updated 2026-12-26T02:35:00-06:00
 */
import { AppError } from '#shared/errors.js';
import type {
  LspCodeAction,
  LspColorInformation,
  LspCompletionItem,
  LspCompletionList,
  LspDiagnostic,
  LspDiagnosticsListResponse,
  LspDocumentHighlight,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspSignatureHelp,
} from '#shared/lsp/index.js';
import { dedupeLocations, runMultiCompletionWithDualTimeout } from '../aggregation.js';
import { mergeHoverResults } from '../completion.js';
import type {
  LspBackendClient,
  LspManager,
  LspManagerOptions,
  LspNavigationCapability,
} from '../types.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspProgressTracker } from './progress-tracker.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

const DEFAULT_DIAGNOSTICS_LIMIT = 50;
const MAX_DIAGNOSTICS_LIMIT = 200;
const DEFAULT_COMPLETION_SOFT_TIMEOUT_MS = 350;
const DEFAULT_COMPLETION_HARD_TIMEOUT_MS = 1_500;
const DEFAULT_HOVER_TIMEOUT_MS = 800;

export type LspRequestDispatcher = Pick<
  LspManager,
  | 'getDiagnostics'
  | 'getDefinition'
  | 'getTypeDefinition'
  | 'getImplementation'
  | 'getDocumentHighlights'
  | 'getReferences'
  | 'getHover'
  | 'getDocumentSymbols'
  | 'getDocumentColors'
  | 'getCompletion'
  | 'resolveCompletionItem'
  | 'getSignatureHelp'
  | 'getCodeActions'
  | 'executeCommand'
  | 'prepareRename'
  | 'renameSymbol'
  | 'syncDocument'
  | 'notifySaved'
  | 'closeDocument'
  | 'formatDocument'
>;

const isOnlyQuickFixRequest = (only?: readonly string[]): boolean =>
  only !== undefined &&
  only.length > 0 &&
  only.every((kind) => kind === 'quickfix' || kind.startsWith('quickfix.'));

export function createLspRequestDispatcher(
  options: LspManagerOptions,
  pool: LspProcessLifecyclePool,
  router: LspWorkspaceRouter,
  progress: LspProgressTracker,
): LspRequestDispatcher {
  const completionSoftTimeoutMs =
    options.completionSoftTimeoutMs ?? DEFAULT_COMPLETION_SOFT_TIMEOUT_MS;
  const completionHardTimeoutMs =
    options.completionHardTimeoutMs ?? DEFAULT_COMPLETION_HARD_TIMEOUT_MS;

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

    async getCompletion(
      projectId,
      relativePath,
      line,
      column,
      queryOptions = {},
    ): Promise<LspCompletionList> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
        queryOptions.serverId,
        queryOptions.excludeServerIds,
      );
      return runMultiCompletionWithDualTimeout({
        clients: activeClients,
        relativePath: normalizedRelative,
        line,
        column,
        triggerKind: queryOptions.triggerKind,
        triggerCharacter: queryOptions.triggerCharacter,
        softTimeoutMs: completionSoftTimeoutMs,
        hardTimeoutMs: queryOptions.serverId
          ? Math.max(completionHardTimeoutMs, 6_000)
          : completionHardTimeoutMs,
        signal: queryOptions.signal,
      });
    },

    async resolveCompletionItem(projectId, relativePath, item, signal): Promise<LspCompletionItem> {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath } = await router.resolveSafeFile(projectRoot, relativePath);
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
        item.serverId,
      );
      const target = activeClients.find((c) => typeof c.resolveCompletionItem === 'function');
      if (!target || !target.resolveCompletionItem) return item;
      return target.resolveCompletionItem(item, signal).catch(() => item);
    },

    async getSignatureHelp(
      projectId,
      relativePath,
      line,
      column,
      queryOptions = {},
    ): Promise<LspSignatureHelp | null> {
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
          getSignatureHelp: NonNullable<LspBackendClient['getSignatureHelp']>;
        } => typeof client.getSignatureHelp === 'function',
      );
      if (candidates.length === 0) return null;
      const results = await Promise.all(
        candidates.map((client) =>
          client
            .getSignatureHelp(normalizedRelative, line, column, {
              triggerCharacter: queryOptions.triggerCharacter,
              isRetrigger: queryOptions.isRetrigger,
              signal: queryOptions.signal,
              timeoutMs: completionHardTimeoutMs,
            })
            .catch(() => null),
        ),
      );
      for (const result of results) {
        if (result && result.signatures.length > 0) return result;
      }
      return null;
    },

    async getCodeActions(projectId, relativePath, range, queryOptions = {}) {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await router.resolveSafeFile(
        projectRoot,
        relativePath,
      );
      const onlyQuickFix = isOnlyQuickFixRequest(queryOptions.only);
      const activeClients = await router.getClientsForCodeActions(
        projectId,
        projectRoot,
        absolutePath,
        onlyQuickFix,
      );
      const candidates = activeClients.filter(
        (
          client,
        ): client is LspBackendClient & {
          getCodeActions: NonNullable<LspBackendClient['getCodeActions']>;
        } => typeof client.getCodeActions === 'function',
      );
      if (candidates.length === 0) return [];

      let targets = candidates;
      if (onlyQuickFix && candidates.length > 1) {
        const matching = candidates.filter(
          (client) => client.hasDiagnosticsAtRange?.(normalizedRelative, range) === true,
        );
        if (matching.length > 0) {
          targets = matching;
        }
      }

      const lists = await Promise.all(
        targets.map((client) =>
          client
            .getCodeActions(normalizedRelative, range, {
              only: queryOptions.only,
              signal: queryOptions.signal,
            })
            .catch(() => [] as readonly LspCodeAction[]),
        ),
      );
      return lists.flat();
    },

    async executeCommand(projectId, relativePath, command, args, execOptions = {}) {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { absolutePath } = await router.resolveSafeFile(projectRoot, relativePath);
      const activeClients = await router.getOrSpawnClientsForPath(
        projectId,
        projectRoot,
        absolutePath,
        execOptions.serverId,
      );
      for (const client of activeClients) {
        if (typeof client.executeCommand !== 'function') continue;
        return client.executeCommand(command, args, execOptions.signal);
      }
      return {};
    },

    async prepareRename(projectId, relativePath, line, column, signal) {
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
        if (typeof client.prepareRename !== 'function') continue;
        const result = await client
          .prepareRename(normalizedRelative, line, column, signal)
          .catch(() => null);
        if (result) return result;
      }
      return null;
    },

    async renameSymbol(projectId, relativePath, line, column, newName, signal) {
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
        if (typeof client.renameSymbol !== 'function') continue;
        const result = await client
          .renameSymbol(normalizedRelative, line, column, newName, signal)
          .catch(() => null);
        if (result && result.changes.length > 0) return result;
      }
      return null;
    },

    async syncDocument(projectId, relativePath, content, version) {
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
      if (activeClients.length === 0) return;
      await Promise.allSettled(
        activeClients.map((client) => client.syncDocument(normalizedRelative, content, version)),
      );
    },

    async notifySaved(projectId, relativePath, content) {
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
      if (activeClients.length === 0) return;
      await Promise.allSettled(
        activeClients.map((client) => client.notifySaved(normalizedRelative, content)),
      );
    },

    async closeDocument(projectId, relativePath) {
      const projectRoot = pool.requireProjectRoot(projectId);
      const { normalizedRelative } = await router.resolveSafeFile(projectRoot, relativePath, true);
      const matchingServerIds = router.findMatchingServerIdsIgnoringEnabled(
        projectId,
        normalizedRelative,
      );
      const activeForProject = [...pool.clients.values()].filter(
        (rec) => rec.projectId === projectId && matchingServerIds.has(rec.client.serverId),
      );
      await Promise.allSettled(
        activeForProject.map((rec) => rec.client.closeDocument(normalizedRelative)),
      );
    },

    async formatDocument(projectId, relativePath, formatOptions, signal) {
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
        if (!client.formatDocument) continue;
        try {
          const edits = await client.formatDocument(normalizedRelative, formatOptions, signal);
          if (edits !== null) return edits;
        } catch {
          // Try next matching adapter if formatting fails.
        }
      }
      return null;
    },
  };
}
