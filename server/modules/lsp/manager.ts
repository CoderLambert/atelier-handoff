/**
 * @file 宿主统一 LSP 生命周期管理器（支持单文件多 LSP 聚合路由与分桶诊断）。
 * @implementation 按 (projectId, serverId, nearestRoot) 单例复用、支持 findAdaptersForPath 多适配器路由、按 (relPath, serverId) 分桶合并诊断、导航位置聚合去重、Quick Fix 已就绪优先与按区间诊断命中精准路由、文档高亮取消透传、补全双水位超时熔断及扩展启停/重启实时联动。
 * @updated 2026-12-24T01:22:00+08:00
 */
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  LspProgressEvent,
  LspProgressItem,
  LspServerStatus,
  LspSignatureHelp,
  LspStatusSummary,
} from '#shared/lsp/index.js';
import { extractFileBasename } from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import {
  createDiagnosticsBucketStore,
  dedupeLocations,
  runMultiCompletionWithDualTimeout,
} from './aggregation.js';
import { mergeHoverResults } from './completion.js';
import {
  collectAllowedExternalReadRoots,
  createExternalReadRootRegistry,
  encodeExternalVirtualPath,
  formatExternalDisplayPath,
} from './external-locations.js';
import { createStdioLspClient } from './jsonrpc-client.js';
import { createDefaultLspAdapters } from './registry.js';
import type {
  LspBackendClient,
  LspClientCapability,
  LspManager,
  LspManagerOptions,
  LspNavigationCapability,
  LspServerAdapter,
} from './types.js';

const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_BROKEN_COOLDOWN_MS = 60 * 1000;
const IDLE_SWEEP_INTERVAL_MS = 60 * 1000;
const DEFAULT_DIAGNOSTICS_LIMIT = 50;
const MAX_DIAGNOSTICS_LIMIT = 200;
const DEFAULT_COMPLETION_SOFT_TIMEOUT_MS = 350;
const DEFAULT_COMPLETION_HARD_TIMEOUT_MS = 1_500;
const DEFAULT_HOVER_TIMEOUT_MS = 800;
const DEFAULT_SLOW_QUERY_PROGRESS_DELAY_MS = 300;
const LIFECYCLE_STARTING_TOKEN = '__lifecycle_starting__';

interface ActiveClientRecord {
  readonly projectId: string;
  readonly client: LspBackendClient;
  lastActivityAt: number;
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

export function createLspManager(options: LspManagerOptions): LspManager {
  const builtinAdapters = options.adapters ?? createDefaultLspAdapters();
  const customAdaptersMap = new Map<string, LspServerAdapter>();
  const getAllAdapters = (): readonly LspServerAdapter[] =>
    customAdaptersMap.size === 0
      ? builtinAdapters
      : [...builtinAdapters, ...customAdaptersMap.values()];
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const brokenCooldownMs = options.brokenCooldownMs ?? DEFAULT_BROKEN_COOLDOWN_MS;
  const completionSoftTimeoutMs =
    options.completionSoftTimeoutMs ?? DEFAULT_COMPLETION_SOFT_TIMEOUT_MS;
  const completionHardTimeoutMs =
    options.completionHardTimeoutMs ?? DEFAULT_COMPLETION_HARD_TIMEOUT_MS;
  const stdioFactory = options.createStdioClient ?? createStdioLspClient;
  const emitDiagnostics = options.emitDiagnostics ?? (() => undefined);
  const emitProgress = options.emitProgress ?? (() => undefined);
  const slowQueryProgressDelayMs =
    options.slowQueryProgressDelayMs ?? DEFAULT_SLOW_QUERY_PROGRESS_DELAY_MS;
  const onServerStateChange = options.onServerStateChange ?? (() => undefined);
  const isServerEnabled = options.isServerEnabled ?? (() => true);

  const activeProgress = new Map<string, { projectId: string; item: LspProgressItem }>();
  let slowQuerySeq = 0;

  const progressKey = (projectId: string, serverId: string, token: string): string =>
    `${projectId}\0${serverId}\0${token}`;

  const publishProgress = (event: LspProgressEvent): void => {
    const key = progressKey(event.projectId, event.serverId, event.token);
    if (event.phase === 'begin') {
      activeProgress.set(key, {
        projectId: event.projectId,
        item: {
          serverId: event.serverId,
          token: event.token,
          kind: event.kind,
          title: event.title,
          ...(event.message !== undefined ? { message: event.message } : {}),
          ...(event.percentage !== undefined ? { percentage: event.percentage } : {}),
          startedAt: Date.now(),
        },
      });
    } else if (event.phase === 'report') {
      const existing = activeProgress.get(key);
      const mergedItem: LspProgressItem = {
        serverId: event.serverId,
        token: event.token,
        kind: existing?.item.kind ?? event.kind,
        title: event.title || existing?.item.title || 'Indexing',
        ...(event.message !== undefined
          ? { message: event.message }
          : existing?.item.message !== undefined
            ? { message: existing.item.message }
            : {}),
        ...(event.percentage !== undefined
          ? { percentage: event.percentage }
          : existing?.item.percentage !== undefined
            ? { percentage: existing.item.percentage }
            : {}),
        startedAt: existing?.item.startedAt ?? Date.now(),
      };
      activeProgress.set(key, { projectId: event.projectId, item: mergedItem });
    } else {
      activeProgress.delete(key);
    }
    try {
      emitProgress(event);
    } catch {
      // Ignore progress listener errors.
    }
  };

  const clearServerProgress = (projectId: string, serverId: string): void => {
    for (const [key, entry] of [...activeProgress.entries()]) {
      if (entry.projectId !== projectId || entry.item.serverId !== serverId) continue;
      activeProgress.delete(key);
      try {
        emitProgress({
          projectId,
          serverId,
          token: entry.item.token,
          phase: 'end',
          kind: entry.item.kind,
          title: entry.item.title,
        });
      } catch {
        // Ignore progress listener errors.
      }
    }
  };

  const clearProjectProgress = (projectId: string): void => {
    for (const [key, entry] of [...activeProgress.entries()]) {
      if (entry.projectId !== projectId) continue;
      activeProgress.delete(key);
      try {
        emitProgress({
          projectId,
          serverId: entry.item.serverId,
          token: entry.item.token,
          phase: 'end',
          kind: entry.item.kind,
          title: entry.item.title,
        });
      } catch {
        // Ignore progress listener errors.
      }
    }
  };

  const withSlowQueryProgress = async <T>(
    projectId: string,
    serverId: string,
    title: string,
    run: () => Promise<T>,
  ): Promise<T> => {
    const token = `__slow_query_${++slowQuerySeq}__`;
    let emitted = false;
    const timer = setTimeout(() => {
      emitted = true;
      publishProgress({
        projectId,
        serverId,
        token,
        phase: 'begin',
        kind: 'querying',
        title,
      });
    }, slowQueryProgressDelayMs);
    timer.unref?.();
    try {
      return await run();
    } finally {
      clearTimeout(timer);
      if (emitted) {
        publishProgress({
          projectId,
          serverId,
          token,
          phase: 'end',
          kind: 'querying',
          title,
        });
      }
    }
  };

  const notifyServerStateChange = (
    projectId: string,
    serverId: string,
    state: LspServerStatus['state'],
  ): void => {
    if (state === 'starting') {
      publishProgress({
        projectId,
        serverId,
        token: LIFECYCLE_STARTING_TOKEN,
        phase: 'begin',
        kind: 'starting',
        title: 'Starting language server',
      });
    } else if (activeProgress.has(progressKey(projectId, serverId, LIFECYCLE_STARTING_TOKEN))) {
      publishProgress({
        projectId,
        serverId,
        token: LIFECYCLE_STARTING_TOKEN,
        phase: 'end',
        kind: 'starting',
        title: 'Starting language server',
      });
    }
    try {
      onServerStateChange({ projectId, serverId, state });
    } catch {
      // Ignore state listener errors.
    }
  };

  const clients = new Map<string, ActiveClientRecord>();
  const spawning = new Map<
    string,
    {
      readonly projectId: string;
      readonly serverId: string;
      backend: 'stdio' | 'ts-native';
      started: boolean;
      readonly root: string;
      readonly languageIds: readonly string[];
      readonly promise: Promise<LspBackendClient | null>;
    }
  >();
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

  const sweepTimer = setInterval(
    () => {
      const now = Date.now();
      for (const [key, rec] of clients.entries()) {
        if (now - rec.lastActivityAt >= idleTimeoutMs) {
          clients.delete(key);
          clearAndEmitServerBuckets(rec.projectId, rec.client.serverId);
          clearServerProgress(rec.projectId, rec.client.serverId);
          notifyServerStateChange(rec.projectId, rec.client.serverId, 'idle');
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
    const projectRoot = requireProjectRoot(projectId);
    const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
    const activeClients = await getClientsForNavigation(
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

  const requireProjectRoot = (projectId: string): string => {
    const root = options.resolveProjectRoot(projectId);
    if (!root) {
      throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
    }
    return root;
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
    const matched = getAllAdapters().filter((adapter) => {
      if (serverIdFilter && adapter.id !== serverIdFilter) return false;
      if (excluded && excluded.has(adapter.id)) return false;
      if (!isServerEnabled(projectId, adapter.id)) return false;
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
        notifyServerStateChange(projectId, adapter.id, 'starting');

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
            publishProgress(event);
          },
          onBroken: (reason) => {
            if (isStaleSpawn()) return;
            clients.delete(key);
            clearAndEmitServerBuckets(projectId, spec.serverId);
            clearServerProgress(projectId, spec.serverId);
            broken.set(key, {
              projectId,
              serverId: spec.serverId,
              backend: spec.backend,
              root: relRoot,
              languageIds: spec.languageIds,
              failedAt: Date.now(),
              reason,
            });
            notifyServerStateChange(projectId, spec.serverId, 'broken');
          },
        });

        if (isStaleSpawn() || !isServerEnabled(projectId, adapter.id)) {
          await client.dispose();
          return null;
        }

        clients.set(key, { projectId, client, lastActivityAt: Date.now() });
        if (spawning.get(key)?.promise === spawnPromise) spawning.delete(key);
        finalState = 'ready';
        notifyServerStateChange(projectId, adapter.id, 'ready');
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
          notifyServerStateChange(projectId, adapter.id, 'broken');
        }
        return null;
      } finally {
        if (spawning.get(key)?.promise === spawnPromise) spawning.delete(key);
        if (emittedStarting && finalState === null && !isStaleSpawn()) {
          notifyServerStateChange(projectId, adapter.id, 'idle');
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
        getOrSpawnClientForAdapter(projectId, projectRoot, absoluteFilePath, adapter),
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

  const clientSupportsCapability = (
    client: LspBackendClient,
    capability: LspClientCapability,
  ): boolean =>
    typeof client.supportsCapability === 'function' ? client.supportsCapability(capability) : true;

  const isOnlyQuickFixRequest = (only?: readonly string[]): boolean =>
    only !== undefined &&
    only.length > 0 &&
    only.every((kind) => kind === 'quickfix' || kind.startsWith('quickfix.'));

  const getClientsForNavigation = async (
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
    capability: LspNavigationCapability,
  ): Promise<LspBackendClient[]> => {
    const matched = findAdaptersForPath(absoluteFilePath, projectId);
    if (matched.length === 0) return [];
    const enabled = matched.filter((adapter) => isServerEnabled(projectId, adapter.id));
    if (enabled.length === 0) return [];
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
      const existing = clients.get(key);
      if (existing && existing.client.state === 'ready') {
        existing.lastActivityAt = Date.now();
        ready.push(existing.client);
      } else {
        pending.push(adapter);
      }
    }
    const readyCapable = ready.filter((client) => clientSupportsCapability(client, capability));
    if (readyCapable.length > 0) {
      // Only short-circuit when at least one ready client actually supports this navigation capability.
      for (const adapter of pending) {
        void getOrSpawnClientForAdapter(projectId, projectRoot, absoluteFilePath, adapter).catch(
          () => undefined,
        );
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
    const matched = findAdaptersForPath(absoluteFilePath, projectId);
    if (matched.length === 0) return [];
    const enabled = matched.filter((adapter) => isServerEnabled(projectId, adapter.id));
    if (enabled.length === 0) return [];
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
      const existing = clients.get(key);
      if (existing && existing.client.state === 'ready') {
        existing.lastActivityAt = Date.now();
        ready.push(existing.client);
      } else {
        pending.push(adapter);
      }
    }
    const readyCapable = ready.filter((client) => clientSupportsCapability(client, 'codeAction'));
    if (readyCapable.length > 0) {
      for (const adapter of pending) {
        void getOrSpawnClientForAdapter(projectId, projectRoot, absoluteFilePath, adapter).catch(
          () => undefined,
        );
      }
      return readyCapable;
    }
    const spawned = await getOrSpawnClientsForPath(projectId, projectRoot, absoluteFilePath);
    return spawned.filter((client) => clientSupportsCapability(client, 'codeAction'));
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
      clearServerProgress(pid, serverId);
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

      const activeProgressList: LspProgressItem[] = [];
      for (const entry of activeProgress.values()) {
        if (entry.projectId === projectId) {
          activeProgressList.push(entry.item);
        }
      }

      return {
        projectId,
        servers,
        totalErrors,
        totalWarnings,
        ...(activeProgressList.length > 0 ? { activeProgress: activeProgressList } : {}),
      };
    },

    async getDiagnostics(projectId, query = {}): Promise<LspDiagnosticsListResponse> {
      const projectRoot = requireProjectRoot(projectId);
      const severity = query.severity ?? 'all';
      const limit = Math.max(
        1,
        Math.min(MAX_DIAGNOSTICS_LIMIT, Math.trunc(query.limit ?? DEFAULT_DIAGNOSTICS_LIMIT)),
      );

      let collected: LspDiagnostic[] = [];
      let normalizedPath: string | undefined;

      if (query.path) {
        const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, query.path);
        normalizedPath = normalizedRelative;
        query.signal?.throwIfAborted();
        const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
        if (activeClients.length > 0) {
          const settled = await Promise.allSettled(
            activeClients.map(async (client) => {
              const list = await client.waitForDiagnostics(
                normalizedRelative,
                query.waitMs ?? 3_000,
                query.signal,
              );
              diagnosticBuckets.setBucket(projectId, normalizedRelative, client.serverId, list);
              return list;
            }),
          );
          for (const result of settled) {
            if (result.status === 'rejected' && query.signal?.aborted) {
              throw result.reason;
            }
          }
          collected = [...diagnosticBuckets.getMergedForFile(projectId, normalizedRelative)];
        }
      } else {
        for (const rec of clients.values()) {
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getClientsForNavigation(
        projectId,
        projectRoot,
        absolutePath,
        'definition',
      );
      if (activeClients.length === 0) return [];
      const primaryServerId = activeClients[0]?.serverId ?? 'lsp';
      return withSlowQueryProgress(projectId, primaryServerId, 'Finding definition', async () => {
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
              (r): r is PromiseFulfilledResult<readonly LspLocation[]> => r.status === 'fulfilled',
            )
            .map((r) => r.value),
        );
      });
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getClientsForNavigation(
        projectId,
        projectRoot,
        absolutePath,
        'references',
      );
      if (activeClients.length === 0) return [];
      const primaryServerId = activeClients[0]?.serverId ?? 'lsp';
      return withSlowQueryProgress(projectId, primaryServerId, 'Finding references', async () => {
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
              (r): r is PromiseFulfilledResult<readonly LspLocation[]> => r.status === 'fulfilled',
            )
            .map((r) => r.value),
        );
      });
    },

    async getHover(projectId, relativePath, line, column, signal): Promise<LspHoverResult | null> {
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const onlyQuickFix = isOnlyQuickFixRequest(queryOptions.only);
      const activeClients = await getClientsForCodeActions(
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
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
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
      if (activeClients.length === 0) return;
      await Promise.allSettled(
        activeClients.map((client) => client.syncDocument(normalizedRelative, content, version)),
      );
    },

    async notifySaved(projectId, relativePath, content) {
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
      if (activeClients.length === 0) return;
      await Promise.allSettled(
        activeClients.map((client) => client.notifySaved(normalizedRelative, content)),
      );
    },

    async closeDocument(projectId, relativePath) {
      const projectRoot = requireProjectRoot(projectId);
      const { normalizedRelative } = await resolveSafeFile(projectRoot, relativePath, true);
      const ext = extname(normalizedRelative).toLowerCase();
      const lowerBase = extractFileBasename(normalizedRelative).toLowerCase();
      const matchingServerIds = new Set(
        getAllAdapters()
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
      const activeForProject = [...clients.values()].filter(
        (rec) => rec.projectId === projectId && matchingServerIds.has(rec.client.serverId),
      );
      await Promise.allSettled(
        activeForProject.map((rec) => rec.client.closeDocument(normalizedRelative)),
      );
    },

    async setCustomAdapters(
      nextAdapters: readonly LspServerAdapter[],
      changedOrRemovedIds?: readonly string[],
    ): Promise<void> {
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
        const affectedProjects = new Set<string>();
        for (const rec of clients.values()) {
          if (rec.client.serverId === serverId) affectedProjects.add(rec.projectId);
        }
        for (const entry of spawning.values()) {
          if (entry.serverId === serverId) affectedProjects.add(entry.projectId);
        }
        for (const b of broken.values()) {
          if (b.serverId === serverId) affectedProjects.add(b.projectId);
        }
        for (const pid of affectedProjects) {
          await disposeMatchingClients(pid, serverId);
        }
      }
    },

    async formatDocument(projectId, relativePath, options, signal) {
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const activeClients = await getOrSpawnClientsForPath(projectId, projectRoot, absolutePath);
      for (const client of activeClients) {
        if (!client.formatDocument) continue;
        try {
          const edits = await client.formatDocument(normalizedRelative, options, signal);
          if (edits !== null) return edits;
        } catch {
          // Try next matching adapter if formatting fails.
        }
      }
      return null;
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
      const affectedProjects = new Set<string>();
      for (const rec of clients.values()) {
        if (rec.client.serverId === serverId) affectedProjects.add(rec.projectId);
      }
      for (const entry of spawning.values()) {
        if (entry.serverId === serverId) affectedProjects.add(entry.projectId);
      }
      for (const b of broken.values()) {
        if (b.serverId === serverId) affectedProjects.add(b.projectId);
      }
      for (const pid of affectedProjects) {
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

      const affectedProjects = new Set<string>();
      for (const rec of clients.values()) {
        if (rec.client.serverId === serverId) affectedProjects.add(rec.projectId);
      }
      for (const entry of spawning.values()) {
        if (entry.serverId === serverId) affectedProjects.add(entry.projectId);
      }
      for (const b of broken.values()) {
        if (b.serverId === serverId) affectedProjects.add(b.projectId);
      }

      for (const pid of affectedProjects) {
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
      clearProjectProgress(projectId);
      externalReadRoots.clearProject(projectId);
      await Promise.allSettled(disposals);
    },

    async disposeAll() {
      managerDisposed = true;
      clearInterval(sweepTimer);
      diagnosticBuckets.clearAll();
      activeProgress.clear();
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
