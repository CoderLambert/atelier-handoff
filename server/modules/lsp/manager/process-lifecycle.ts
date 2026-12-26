/**
 * @file LSP 进程生命周期池与诊断分桶/外部只读根管理器。
 * @implementation 负责按 (projectId, serverId, nearestRoot) 复用与去重拉起客户端、断路器冷却、空闲回收定时器、代际 epoch 防并发竞态、配置热更新、启停同步及项目/全局释放。
 * @updated 2026-12-26T02:35:00-06:00
 */
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '#shared/errors.js';
import type { LspServerStatus, LspStatusSummary } from '#shared/lsp/index.js';
import { createDiagnosticsBucketStore } from '../aggregation.js';
import {
  collectAllowedExternalReadRoots,
  createExternalReadRootRegistry,
  encodeExternalVirtualPath,
  formatExternalDisplayPath,
} from '../external-locations.js';
import { createStdioLspClient } from '../jsonrpc-client.js';
import { createDefaultLspAdapters } from '../registry.js';
import type {
  LspBackendClient,
  LspManager,
  LspManagerOptions,
  LspServerAdapter,
} from '../types.js';
import type { LspProgressTracker } from './progress-tracker.js';

const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_BROKEN_COOLDOWN_MS = 60 * 1000;
const IDLE_SWEEP_INTERVAL_MS = 60 * 1000;

export interface ActiveClientRecord {
  readonly projectId: string;
  readonly client: LspBackendClient;
  lastActivityAt: number;
}

interface SpawningEntry {
  readonly projectId: string;
  readonly serverId: string;
  backend: 'stdio' | 'ts-native';
  started: boolean;
  readonly root: string;
  readonly languageIds: readonly string[];
  readonly promise: Promise<LspBackendClient | null>;
}

interface BrokenRecord {
  readonly projectId: string;
  readonly serverId: string;
  readonly backend: 'stdio' | 'ts-native';
  readonly root: string;
  readonly languageIds: readonly string[];
  readonly failedAt: number;
  readonly reason: string;
}

export interface LspProcessLifecyclePool {
  readonly clients: ReadonlyMap<string, ActiveClientRecord>;
  readonly diagnosticBuckets: ReturnType<typeof createDiagnosticsBucketStore>;
  readonly isServerEnabled: (projectId: string, serverId: string) => boolean;
  getAllAdapters(): readonly LspServerAdapter[];
  requireProjectRoot(projectId: string): string;
  getOrSpawnClientForAdapter(
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    adapter: LspServerAdapter,
  ): Promise<LspBackendClient | null>;
  getStatus: LspManager['getStatus'];
  setCustomAdapters: LspManager['setCustomAdapters'];
  getLogs: LspManager['getLogs'];
  restartServer: LspManager['restartServer'];
  disposeServer: LspManager['disposeServer'];
  syncServerEnabled: LspManager['syncServerEnabled'];
  syncServerSettings: LspManager['syncServerSettings'];
  registerExternalReadRoots: LspManager['registerExternalReadRoots'];
  readExternalFile: LspManager['readExternalFile'];
  disposeProject: LspManager['disposeProject'];
  disposeAll: LspManager['disposeAll'];
}

export function createLspProcessLifecyclePool(
  options: LspManagerOptions,
  progress: LspProgressTracker,
): LspProcessLifecyclePool {
  const builtinAdapters = options.adapters ?? createDefaultLspAdapters();
  const customAdaptersMap = new Map<string, LspServerAdapter>();
  const getAllAdapters = (): readonly LspServerAdapter[] =>
    customAdaptersMap.size === 0
      ? builtinAdapters
      : [...builtinAdapters, ...customAdaptersMap.values()];

  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const brokenCooldownMs = options.brokenCooldownMs ?? DEFAULT_BROKEN_COOLDOWN_MS;
  const stdioFactory = options.createStdioClient ?? createStdioLspClient;
  const emitDiagnostics = options.emitDiagnostics ?? (() => undefined);
  const isServerEnabled = options.isServerEnabled ?? (() => true);

  const clients = new Map<string, ActiveClientRecord>();
  const spawning = new Map<string, SpawningEntry>();
  const broken = new Map<string, BrokenRecord>();
  const projectEpochs = new Map<string, number>();
  const serverEpochs = new Map<string, number>();
  const settingsRevisions = new Map<string, number>();
  const diagnosticBuckets = createDiagnosticsBucketStore();
  const externalReadRoots = createExternalReadRootRegistry({
    ...(options.dataDir ? { dataDir: options.dataDir } : {}),
  });
  let managerDisposed = false;

  const getProjectEpoch = (projectId: string): number => projectEpochs.get(projectId) ?? 0;
  const bumpProjectEpoch = (projectId: string): void => {
    projectEpochs.set(projectId, getProjectEpoch(projectId) + 1);
  };
  const serverEpochKey = (projectId: string, serverId: string): string =>
    `${projectId}:${serverId}`;
  const getServerEpoch = (projectId: string, serverId: string): number =>
    serverEpochs.get(serverEpochKey(projectId, serverId)) ?? 0;
  const bumpServerEpoch = (projectId: string, serverId: string): void => {
    serverEpochs.set(serverEpochKey(projectId, serverId), getServerEpoch(projectId, serverId) + 1);
  };

  const clearAndEmitServerBuckets = (projectId: string, serverId: string): void => {
    const events = diagnosticBuckets.clearServer(projectId, serverId);
    for (const event of events) {
      emitDiagnostics(event);
    }
  };

  const requireProjectRoot = (projectId: string): string => {
    const root = options.resolveProjectRoot(projectId);
    if (!root) {
      throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
    }
    return root;
  };

  const sweepTimer = setInterval(
    () => {
      const now = Date.now();
      for (const [key, rec] of clients.entries()) {
        if (now - rec.lastActivityAt >= idleTimeoutMs) {
          clients.delete(key);
          clearAndEmitServerBuckets(rec.projectId, rec.client.serverId);
          progress.clearServerProgress(rec.projectId, rec.client.serverId);
          progress.notifyServerStateChange(rec.projectId, rec.client.serverId, 'idle');
          void rec.client.dispose();
        }
      }
      for (const [key, b] of broken.entries()) {
        if (now - b.failedAt >= brokenCooldownMs) {
          broken.delete(key);
        }
      }
    },
    Math.min(IDLE_SWEEP_INTERVAL_MS, Math.max(1000, Math.floor(idleTimeoutMs / 2))),
  );
  sweepTimer.unref?.();

  const getOrSpawnClientForAdapter = async (
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    adapter: LspServerAdapter,
  ): Promise<LspBackendClient | null> => {
    if (managerDisposed || !isServerEnabled(projectId, adapter.id)) return null;
    const nearestRoot = await adapter.resolveRoot(absoluteFilePath, projectRoot);
    if (!nearestRoot || managerDisposed || !isServerEnabled(projectId, adapter.id)) return null;

    const key = `${projectId}:${adapter.id}:${nearestRoot}`;
    const existing = clients.get(key);
    if (existing && existing.client.state === 'ready') {
      existing.lastActivityAt = Date.now();
      return existing.client;
    }

    const brokenEntry = broken.get(key);
    if (brokenEntry) {
      if (Date.now() - brokenEntry.failedAt < brokenCooldownMs) return null;
      broken.delete(key);
    }

    const inflight = spawning.get(key);
    if (inflight) return inflight.promise;

    const spawnEpoch = getProjectEpoch(projectId);
    const spawnServerEpoch = getServerEpoch(projectId, adapter.id);
    const spawnSettingsRev = settingsRevisions.get(adapter.id) ?? 0;
    const relRoot = relative(projectRoot, nearestRoot).replace(/\\/gu, '/') || '.';
    const isStaleSpawn = (): boolean =>
      managerDisposed ||
      getProjectEpoch(projectId) !== spawnEpoch ||
      getServerEpoch(projectId, adapter.id) !== spawnServerEpoch;
    let resolvedBackend: 'stdio' | 'ts-native' = 'stdio';
    let emittedStarting = false;
    let finalState: LspServerStatus['state'] | null = null;
    let spawnPromise: Promise<LspBackendClient | null> | undefined;
    spawnPromise = (async (): Promise<LspBackendClient | null> => {
      try {
        await Promise.resolve();
        const spec = await adapter.resolveSpawn(
          nearestRoot,
          projectRoot,
          absoluteFilePath,
          projectId,
        );
        if (!spec || isStaleSpawn() || !isServerEnabled(projectId, adapter.id)) {
          return null;
        }
        resolvedBackend = spec.backend;
        const currentEntry = spawning.get(key);
        if (currentEntry && currentEntry.promise === spawnPromise) {
          currentEntry.backend = spec.backend;
          currentEntry.started = true;
        }
        emittedStarting = true;
        progress.notifyServerStateChange(projectId, adapter.id, 'starting');

        const allowExternal = spec.allowExternalLocations !== false;
        if (allowExternal) {
          externalReadRoots.registerRoots(
            projectId,
            collectAllowedExternalReadRoots({
              serverId: spec.serverId,
              root: spec.root,
              projectRoot,
            }),
          );
        }

        const client = await stdioFactory({
          spec,
          projectId,
          projectRoot,
          ...(allowExternal
            ? {
                resolveExternalLocation: async (uri) => {
                  if (!uri.startsWith('file://')) return null;
                  let absPath: string;
                  try {
                    absPath = resolve(fileURLToPath(uri));
                  } catch {
                    return null;
                  }
                  const allowed = await externalReadRoots.isAllowedExternalFile(projectId, absPath);
                  if (!allowed) return null;
                  const virtualPath = encodeExternalVirtualPath(allowed);
                  return {
                    path: virtualPath,
                    displayPath: formatExternalDisplayPath(virtualPath),
                  };
                },
              }
            : {}),
          onDiagnostics: (event) => {
            if (isStaleSpawn()) return;
            const merged = diagnosticBuckets.setBucket(
              projectId,
              event.path,
              spec.serverId,
              event.diagnostics,
            );
            emitDiagnostics(merged);
          },
          onProgress: (event) => {
            if (isStaleSpawn()) return;
            progress.publishProgress(event);
          },
          onBroken: (reason) => {
            if (isStaleSpawn()) return;
            clients.delete(key);
            clearAndEmitServerBuckets(projectId, spec.serverId);
            progress.clearServerProgress(projectId, spec.serverId);
            broken.set(key, {
              projectId,
              serverId: spec.serverId,
              backend: spec.backend,
              root: relRoot,
              languageIds: spec.languageIds,
              failedAt: Date.now(),
              reason,
            });
            progress.notifyServerStateChange(projectId, spec.serverId, 'broken');
          },
        });

        if (isStaleSpawn() || !isServerEnabled(projectId, adapter.id)) {
          await client.dispose();
          return null;
        }

        clients.set(key, { projectId, client, lastActivityAt: Date.now() });
        if (spawning.get(key)?.promise === spawnPromise) spawning.delete(key);
        finalState = 'ready';
        progress.notifyServerStateChange(projectId, adapter.id, 'ready');
        if (
          (settingsRevisions.get(adapter.id) ?? 0) !== spawnSettingsRev &&
          adapter.resolveSettings
        ) {
          const freshSettings = await adapter.resolveSettings(nearestRoot, projectRoot, projectId);
          if (freshSettings) {
            await client.updateConfiguration?.(freshSettings).catch(() => undefined);
          }
        }
        return client;
      } catch (error) {
        if (spawning.get(key)?.promise === spawnPromise) spawning.delete(key);
        if (!isStaleSpawn()) {
          const reason = error instanceof Error ? error.message : String(error);
          broken.set(key, {
            projectId,
            serverId: adapter.id,
            backend: resolvedBackend,
            root: relRoot,
            languageIds: adapter.languageIds,
            failedAt: Date.now(),
            reason,
          });
          finalState = 'broken';
          progress.notifyServerStateChange(projectId, adapter.id, 'broken');
        }
        return null;
      } finally {
        if (spawning.get(key)?.promise === spawnPromise) spawning.delete(key);
        if (emittedStarting && finalState === null && !isStaleSpawn()) {
          progress.notifyServerStateChange(projectId, adapter.id, 'idle');
        }
      }
    })();

    spawning.set(key, {
      projectId,
      serverId: adapter.id,
      backend: resolvedBackend,
      started: false,
      root: relRoot,
      languageIds: adapter.languageIds,
      promise: spawnPromise,
    });
    return spawnPromise;
  };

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
    clients,
    diagnosticBuckets,
    isServerEnabled,
    getAllAdapters,
    requireProjectRoot,
    getOrSpawnClientForAdapter,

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
      managerDisposed = true;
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
