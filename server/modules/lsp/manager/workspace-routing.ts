/**
 * @file LSP 工作区路径安全解析与多适配器路由选择器。
 * @implementation 负责按扩展名/无扩展文件名/宿主伴生扩展匹配并排序适配器、安全解析项目相对路径、按能力筛选已就绪客户端（导航与 Quick Fix 短路路由）以及并发拉起缺失客户端。
 * @updated 2026-12-26T02:35:00-06:00
 */
import { extname, relative } from 'node:path';
import { extractFileBasename } from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import type {
  LspBackendClient,
  LspClientCapability,
  LspManagerOptions,
  LspNavigationCapability,
  LspServerAdapter,
} from '../types.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';

export interface LspWorkspaceRouter {
  resolveSafeFile(
    projectRoot: string,
    relativePath: string,
    allowMissing?: boolean,
  ): Promise<{ absolutePath: string; normalizedRelative: string }>;
  findAdaptersForPath(
    filePath: string,
    projectId: string,
    serverIdFilter?: string,
    excludeServerIds?: readonly string[],
  ): readonly LspServerAdapter[];
  getOrSpawnClientsForPath(
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    serverIdFilter?: string,
    excludeServerIds?: readonly string[],
  ): Promise<LspBackendClient[]>;
  getClientsForNavigation(
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    capability: LspNavigationCapability,
  ): Promise<LspBackendClient[]>;
  getClientsForCodeActions(
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    onlyQuickFix: boolean,
  ): Promise<LspBackendClient[]>;
  findMatchingServerIdsIgnoringEnabled(projectId: string, normalizedRelative: string): Set<string>;
}

function clientSupportsCapability(
  client: LspBackendClient,
  capability: LspClientCapability,
): boolean {
  return typeof client.supportsCapability === 'function'
    ? client.supportsCapability(capability)
    : true;
}

export function createLspWorkspaceRouter(
  options: LspManagerOptions,
  pool: LspProcessLifecyclePool,
): LspWorkspaceRouter {
  const resolveSafeFile = async (
    projectRoot: string,
    relativePath: string,
    allowMissing = false,
  ): Promise<{ absolutePath: string; normalizedRelative: string }> => {
    const absolutePath = await resolveProjectPath(
      projectRoot,
      relativePath,
      allowMissing ? { create: true } : { allowReadOnlyDependencies: true },
    );
    const normalizedRelative = relative(projectRoot, absolutePath).replace(/\\/gu, '/');
    return { absolutePath, normalizedRelative };
  };

  const findAdaptersForPath = (
    filePath: string,
    projectId: string,
    serverIdFilter?: string,
    excludeServerIds?: readonly string[],
  ): readonly LspServerAdapter[] => {
    const ext = extname(filePath).toLowerCase();
    const lowerBase = extractFileBasename(filePath).toLowerCase();
    const excluded =
      excludeServerIds && excludeServerIds.length > 0 ? new Set(excludeServerIds) : null;
    const matched = pool.getAllAdapters().filter((adapter) => {
      if (serverIdFilter && adapter.id !== serverIdFilter) return false;
      if (excluded && excluded.has(adapter.id)) return false;
      if (!pool.isServerEnabled(projectId, adapter.id)) return false;
      if (ext && adapter.extensions.includes(ext)) return true;
      if (lowerBase && adapter.filenames?.some((name) => name.toLowerCase() === lowerBase))
        return true;
      if (ext && options.getHostExtensions) {
        const extra = options.getHostExtensions(projectId, adapter.id);
        if (extra.some((candidate) => candidate.toLowerCase() === ext)) return true;
      }
      return false;
    });
    return matched.sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
  };

  const getOrSpawnClientsForPath = async (
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    serverIdFilter?: string,
    excludeServerIds?: readonly string[],
  ): Promise<LspBackendClient[]> => {
    const matched = findAdaptersForPath(
      absoluteFilePath,
      projectId,
      serverIdFilter,
      excludeServerIds,
    );
    if (matched.length === 0) return [];
    const settled = await Promise.allSettled(
      matched.map((adapter) =>
        pool.getOrSpawnClientForAdapter(projectId, projectRoot, absoluteFilePath, adapter),
      ),
    );
    const active: LspBackendClient[] = [];
    for (const result of settled) {
      if (result.status === 'fulfilled' && result.value) {
        active.push(result.value);
      }
    }
    return active;
  };

  const resolveReadyCapableClients = async (
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    capability: LspClientCapability,
  ): Promise<{ readyCapable: LspBackendClient[]; pending: LspServerAdapter[] }> => {
    const matched = findAdaptersForPath(absoluteFilePath, projectId);
    if (matched.length === 0) return { readyCapable: [], pending: [] };
    const enabled = matched.filter((adapter) => pool.isServerEnabled(projectId, adapter.id));
    if (enabled.length === 0) return { readyCapable: [], pending: [] };
    const resolvedRoots = await Promise.all(
      enabled.map(async (adapter) => ({
        adapter,
        nearestRoot: await adapter.resolveRoot(absoluteFilePath, projectRoot),
      })),
    );
    const ready: LspBackendClient[] = [];
    const pending: LspServerAdapter[] = [];
    for (const { adapter, nearestRoot } of resolvedRoots) {
      if (!nearestRoot) continue;
      const key = `${projectId}:${adapter.id}:${nearestRoot}`;
      const existing = pool.clients.get(key);
      if (existing && existing.client.state === 'ready') {
        existing.lastActivityAt = Date.now();
        ready.push(existing.client);
      } else {
        pending.push(adapter);
      }
    }
    return {
      readyCapable: ready.filter((client) => clientSupportsCapability(client, capability)),
      pending,
    };
  };

  const getClientsForNavigation = async (
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    capability: LspNavigationCapability,
  ): Promise<LspBackendClient[]> => {
    const { readyCapable, pending } = await resolveReadyCapableClients(
      projectId,
      projectRoot,
      absoluteFilePath,
      capability,
    );
    if (readyCapable.length > 0) {
      // Only short-circuit when at least one ready client actually supports this navigation capability.
      for (const adapter of pending) {
        void pool
          .getOrSpawnClientForAdapter(projectId, projectRoot, absoluteFilePath, adapter)
          .catch(() => undefined);
      }
      return readyCapable;
    }
    return getOrSpawnClientsForPath(projectId, projectRoot, absoluteFilePath);
  };

  const getClientsForCodeActions = async (
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    onlyQuickFix: boolean,
  ): Promise<LspBackendClient[]> => {
    if (!onlyQuickFix) {
      const active = await getOrSpawnClientsForPath(projectId, projectRoot, absoluteFilePath);
      return active.filter((client) => clientSupportsCapability(client, 'codeAction'));
    }
    const { readyCapable, pending } = await resolveReadyCapableClients(
      projectId,
      projectRoot,
      absoluteFilePath,
      'codeAction',
    );
    if (readyCapable.length > 0) {
      for (const adapter of pending) {
        void pool
          .getOrSpawnClientForAdapter(projectId, projectRoot, absoluteFilePath, adapter)
          .catch(() => undefined);
      }
      return readyCapable;
    }
    const spawned = await getOrSpawnClientsForPath(projectId, projectRoot, absoluteFilePath);
    return spawned.filter((client) => clientSupportsCapability(client, 'codeAction'));
  };

  const findMatchingServerIdsIgnoringEnabled = (
    projectId: string,
    normalizedRelative: string,
  ): Set<string> => {
    const ext = extname(normalizedRelative).toLowerCase();
    const lowerBase = extractFileBasename(normalizedRelative).toLowerCase();
    return new Set(
      pool
        .getAllAdapters()
        .filter((adapter) => {
          if (ext && adapter.extensions.includes(ext)) return true;
          if (lowerBase && adapter.filenames?.some((name) => name.toLowerCase() === lowerBase)) {
            return true;
          }
          if (ext && options.getHostExtensions) {
            const extra = options.getHostExtensions(projectId, adapter.id);
            if (extra.some((candidate) => candidate.toLowerCase() === ext)) return true;
          }
          return false;
        })
        .map((adapter) => adapter.id),
    );
  };

  return {
    resolveSafeFile,
    findAdaptersForPath,
    getOrSpawnClientsForPath,
    getClientsForNavigation,
    getClientsForCodeActions,
    findMatchingServerIdsIgnoringEnabled,
  };
}
