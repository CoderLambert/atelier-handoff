/**
 * @file 封装 LSP 进程池的状态汇总、日志查询、配置热同步、自定义适配器更新与分级销毁操作。
 * @implementation 从 manager/process-lifecycle.ts 拆出，通过 LspPoolStateContext 访问客户端池状态。
 * @updated 2026-12-26T08:20:00-06:00
 */
import type { LspServerStatus, LspStatusSummary } from '#shared/lsp/index.js';
import type { LspPoolStateContext, LspProcessLifecyclePool } from './pool-types.js';

export type LspPoolOperations = Omit<
  LspProcessLifecyclePool,
  | 'clients'
  | 'diagnosticBuckets'
  | 'isServerEnabled'
  | 'getAllAdapters'
  | 'requireProjectRoot'
  | 'getOrSpawnClientForAdapter'
>;

export function createLspPoolOperations(ctx: LspPoolStateContext): LspPoolOperations {
  const {
    clients,
    spawning,
    broken,
    customAdaptersMap,
    settingsRevisions,
    diagnosticBuckets,
    externalReadRoots,
    progress,
    sweepTimer,
    brokenCooldownMs,
    getAllAdapters,
    requireProjectRoot,
    bumpProjectEpoch,
    bumpServerEpoch,
    clearAndEmitServerBuckets,
    isServerEnabled,
    markManagerDisposed,
  } = ctx;
  const collectAffectedProjectsForServer = (serverId: string): Set<string> => {
    const affected = new Set<string>();
    for (const rec of clients.values()) {
      if (rec.client.serverId === serverId) affected.add(rec.projectId);
    }
    for (const entry of spawning.values()) {
      if (entry.serverId === serverId) affected.add(entry.projectId);
    }
    for (const b of broken.values()) {
      if (b.serverId === serverId) affected.add(b.projectId);
    }
    return affected;
  };

  const disposeMatchingClients = async (
    projectId: string | null,
    serverId: string,
  ): Promise<void> => {
    const disposals: Promise<void>[] = [];
    const clearedProjects = new Set<string>();
    for (const [key, rec] of clients.entries()) {
      if (rec.client.serverId !== serverId) continue;
      if (projectId !== null && rec.projectId !== projectId) continue;
      clients.delete(key);
      clearedProjects.add(rec.projectId);
      disposals.push(rec.client.dispose());
    }
    for (const [key, entry] of spawning.entries()) {
      if (entry.serverId !== serverId) continue;
      if (projectId !== null && entry.projectId !== projectId) continue;
      spawning.delete(key);
      clearedProjects.add(entry.projectId);
    }
    for (const [key, b] of broken.entries()) {
      if (b.serverId !== serverId) continue;
      if (projectId !== null && b.projectId !== projectId) continue;
      broken.delete(key);
      clearedProjects.add(b.projectId);
    }
    if (projectId !== null) {
      clearedProjects.add(projectId);
    }
    for (const pid of clearedProjects) {
      bumpServerEpoch(pid, serverId);
      clearAndEmitServerBuckets(pid, serverId);
      progress.clearServerProgress(pid, serverId);
    }
    await Promise.allSettled(disposals);
  };

  return {
    getStatus(projectId): LspStatusSummary {
      requireProjectRoot(projectId);
      const servers: LspServerStatus[] = [];
      let totalErrors = 0;
      let totalWarnings = 0;

      for (const rec of clients.values()) {
        if (rec.projectId !== projectId) continue;
        const status = rec.client.getStatus();
        servers.push(status);
        totalErrors += status.errorCount;
        totalWarnings += status.warningCount;
      }

      for (const [key, s] of spawning.entries()) {
        if (s.projectId !== projectId || !s.started || clients.has(key)) continue;
        servers.push({
          serverId: s.serverId,
          backend: s.backend,
          languageIds: [...s.languageIds],
          root: s.root,
          state: 'starting',
          errorCount: 0,
          warningCount: 0,
        });
      }

      for (const b of broken.values()) {
        if (b.projectId !== projectId) continue;
        if (Date.now() - b.failedAt >= brokenCooldownMs) continue;
        servers.push({
          serverId: b.serverId,
          backend: b.backend,
          languageIds: [...b.languageIds],
          root: b.root,
          state: 'broken',
          errorCount: 0,
          warningCount: 0,
          lastError: b.reason,
        });
      }

      const activeProgressList = progress.getProjectProgress(projectId);
      return {
        projectId,
        servers,
        totalErrors,
        totalWarnings,
        ...(activeProgressList.length > 0 ? { activeProgress: activeProgressList } : {}),
      };
    },

    async setCustomAdapters(nextAdapters, changedOrRemovedIds) {
      const previousIds = new Set(customAdaptersMap.keys());
      const nextIds = new Set(nextAdapters.map((item) => item.id));
      const toDispose = new Set<string>(changedOrRemovedIds ?? []);
      for (const prevId of previousIds) {
        if (!nextIds.has(prevId)) toDispose.add(prevId);
      }
      if (!changedOrRemovedIds) {
        for (const nextId of nextIds) toDispose.add(nextId);
      }
      customAdaptersMap.clear();
      for (const adapter of nextAdapters) {
        customAdaptersMap.set(adapter.id, adapter);
      }
      for (const serverId of toDispose) {
        for (const pid of collectAffectedProjectsForServer(serverId)) {
          await disposeMatchingClients(pid, serverId);
        }
      }
    },

    getLogs(projectId, serverId) {
      const entries = [];
      for (const rec of clients.values()) {
        if (rec.projectId !== projectId) continue;
        if (serverId && rec.client.serverId !== serverId) continue;
        const clientLogs = rec.client.getLogs?.() ?? [];
        for (const item of clientLogs) {
          entries.push(item);
        }
      }
      entries.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      return entries.slice(-100);
    },

    async restartServer(projectId, serverId) {
      requireProjectRoot(projectId);
      await disposeMatchingClients(projectId, serverId);
    },

    async disposeServer(projectId, serverId) {
      if (projectId !== null) {
        await disposeMatchingClients(projectId, serverId);
        return;
      }
      for (const pid of collectAffectedProjectsForServer(serverId)) {
        await disposeMatchingClients(pid, serverId);
      }
    },

    async syncServerEnabled(projectId, serverId, enabled) {
      if (projectId !== null) {
        if (!enabled || !isServerEnabled(projectId, serverId)) {
          await disposeMatchingClients(projectId, serverId);
          return;
        }
        for (const [key, b] of broken.entries()) {
          if (b.serverId === serverId && b.projectId === projectId) {
            broken.delete(key);
          }
        }
        return;
      }

      for (const pid of collectAffectedProjectsForServer(serverId)) {
        if (!isServerEnabled(pid, serverId)) {
          await disposeMatchingClients(pid, serverId);
        } else {
          for (const [key, b] of broken.entries()) {
            if (b.serverId === serverId && b.projectId === pid) {
              broken.delete(key);
            }
          }
        }
      }
    },

    async syncServerSettings(projectId, serverId) {
      settingsRevisions.set(serverId, (settingsRevisions.get(serverId) ?? 0) + 1);
      const adapter = getAllAdapters().find((item) => item.id === serverId);
      if (!adapter?.resolveSettings) return;
      const matching = [...clients.values()].filter(
        (rec) =>
          rec.client.serverId === serverId && (projectId === null || rec.projectId === projectId),
      );
      if (matching.length === 0) return;
      await Promise.allSettled(
        matching.map(async (rec) => {
          const nextSettings = await adapter.resolveSettings?.(
            rec.client.root,
            rec.client.projectRoot,
            rec.projectId,
          );
          if (nextSettings) {
            await rec.client.updateConfiguration?.(nextSettings);
          }
        }),
      );
    },

    registerExternalReadRoots(projectId, roots) {
      externalReadRoots.registerRoots(projectId, roots);
    },

    readExternalFile(projectId, virtualPath) {
      return externalReadRoots.readExternalFile(projectId, virtualPath);
    },

    async disposeProject(projectId) {
      bumpProjectEpoch(projectId);
      const affectedServerIds = new Set<string>();
      const disposals: Promise<void>[] = [];
      for (const [key, rec] of clients.entries()) {
        if (rec.projectId === projectId) {
          affectedServerIds.add(rec.client.serverId);
          clients.delete(key);
          disposals.push(rec.client.dispose());
        }
      }
      for (const [key, entry] of spawning.entries()) {
        if (entry.projectId === projectId) {
          affectedServerIds.add(entry.serverId);
          spawning.delete(key);
        }
      }
      for (const [key, b] of broken.entries()) {
        if (b.projectId === projectId) broken.delete(key);
      }
      for (const serverId of affectedServerIds) {
        clearAndEmitServerBuckets(projectId, serverId);
      }
      diagnosticBuckets.clearProject(projectId);
      progress.clearProjectProgress(projectId);
      externalReadRoots.clearProject(projectId);
      await Promise.allSettled(disposals);
    },

    async disposeAll() {
      markManagerDisposed();
      clearInterval(sweepTimer);
      diagnosticBuckets.clearAll();
      progress.clearAll();
      externalReadRoots.clearAll();
      const disposals: Promise<void>[] = [];
      for (const rec of clients.values()) {
        disposals.push(rec.client.dispose());
      }
      clients.clear();
      spawning.clear();
      broken.clear();
      await Promise.allSettled(disposals);
    },
  };
}
