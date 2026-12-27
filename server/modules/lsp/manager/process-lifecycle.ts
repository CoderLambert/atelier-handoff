/**
 * @file LSP 进程生命周期池与诊断分桶/外部只读根管理器。
 * @implementation 负责按 (projectId, serverId, nearestRoot) 复用与去重拉起客户端、断路器冷却、空闲回收定时器、代际 epoch 防并发竞态、配置热更新、启停同步及项目/全局释放。
 * @updated 2026-12-27T09:56:00-08:00
 */
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '#shared/errors.js';
import type { LspServerStatus } from '#shared/lsp/index.js';
import { createDiagnosticsBucketStore } from '../aggregation.js';
import {
  collectAllowedExternalReadRoots,
  createExternalReadRootRegistry,
  encodeExternalVirtualPath,
  formatExternalDisplayPath,
} from '../external-locations.js';
import { createStdioLspClient } from '../jsonrpc-client.js';
import { createDefaultLspAdapters } from '../registry.js';
import type { LspBackendClient, LspManagerOptions, LspServerAdapter } from '../types.js';
import { createLspPoolOperations } from './pool-operations.js';
import type {
  ActiveClientRecord,
  BrokenRecord,
  LspProcessLifecyclePool,
  SpawningEntry,
} from './pool-types.js';
import type { LspProgressTracker } from './progress-tracker.js';

export type { ActiveClientRecord, LspProcessLifecyclePool };

const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_BROKEN_COOLDOWN_MS = 60 * 1000;
const IDLE_SWEEP_INTERVAL_MS = 60 * 1000;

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
            if (
              event.path
                .replace(/\\/gu, '/')
                .split('/')
                .some((seg) => seg.startsWith('.__atelier_ast_dryrun_'))
            ) {
              return;
            }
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

  const poolOps = createLspPoolOperations({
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
    isServerEnabled,
    bumpProjectEpoch,
    bumpServerEpoch,
    clearAndEmitServerBuckets,
    markManagerDisposed: () => {
      managerDisposed = true;
    },
    emitDiagnostics,
  });

  return {
    clients,
    diagnosticBuckets,
    isServerEnabled,
    getAllAdapters,
    requireProjectRoot,
    getOrSpawnClientForAdapter,
    ...poolOps,
  };
}
