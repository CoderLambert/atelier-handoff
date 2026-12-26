/**
 * @file LSP 管理器补全、补全项解析与签名帮助调度器。
 * @implementation 负责多后端双水位超时补全聚合、补全项按 serverId 精准路由解析及函数签名帮助分发。
 * @updated 2026-12-26T00:50:00-08:00
 */
import type { LspCompletionItem, LspCompletionList, LspSignatureHelp } from '#shared/lsp/index.js';
import { runMultiCompletionWithDualTimeout } from '../aggregation.js';
import type { LspBackendClient, LspManager, LspManagerOptions } from '../types.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

const DEFAULT_COMPLETION_SOFT_TIMEOUT_MS = 350;
const DEFAULT_COMPLETION_HARD_TIMEOUT_MS = 1_500;

export type LspCompletionDispatcher = Pick<
  LspManager,
  'getCompletion' | 'resolveCompletionItem' | 'getSignatureHelp'
>;

export function createLspCompletionDispatcher(
  options: LspManagerOptions,
  pool: LspProcessLifecyclePool,
  router: LspWorkspaceRouter,
): LspCompletionDispatcher {
  const completionSoftTimeoutMs =
    options.completionSoftTimeoutMs ?? DEFAULT_COMPLETION_SOFT_TIMEOUT_MS;
  const completionHardTimeoutMs =
    options.completionHardTimeoutMs ?? DEFAULT_COMPLETION_HARD_TIMEOUT_MS;

  return {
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
  };
}
