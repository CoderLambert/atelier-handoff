/**
 * @file LSP 管理器代码编辑、文档同步、重命名与格式化调度器。
 * @implementation 负责 Quick Fix 按诊断区间精准路由、executeCommand、prepareRename/renameSymbol、文档同步通知与 formatDocument 调度。
 * @updated 2026-12-26T00:50:00-08:00
 */
import type { LspCodeAction } from '#shared/lsp/index.js';
import { OXLINT_LIVE_SERVER_ID } from '../aggregation.js';
import type { LspBackendClient, LspManager } from '../types.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

export type LspEditingDispatcher = Pick<
  LspManager,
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

export function createLspEditingDispatcher(
  pool: LspProcessLifecyclePool,
  router: LspWorkspaceRouter,
): LspEditingDispatcher {
  return {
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
      if (matchingServerIds.has(OXLINT_LIVE_SERVER_ID)) {
        pool.diagnosticBuckets.releaseLiveOwner(
          projectId,
          normalizedRelative,
          OXLINT_LIVE_SERVER_ID,
        );
      }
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
