/**
 * @file 宿主统一 LSP 生命周期管理器。
 * @implementation 对标 OpenCode 架构：按 (projectId, serverId, nearestRoot) 单例复用、spawning 并发去重与关停/销毁代际保护、60s broken 熔断冷却、10 分钟空闲回收与工作区路径安全护栏。
 * @updated 2026-12-21T01:40:00-08:00
 */
import { extname, relative } from 'node:path';
import { AppError } from '#shared/errors.js';
import type {
  LspDiagnostic,
  LspDiagnosticsListResponse,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspServerStatus,
  LspStatusSummary,
} from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { createStdioLspClient } from './jsonrpc-client.js';
import { createDefaultLspAdapters } from './registry.js';
import type { LspBackendClient, LspManager, LspManagerOptions, LspServerAdapter } from './types.js';

const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_BROKEN_COOLDOWN_MS = 60 * 1000;
const IDLE_SWEEP_INTERVAL_MS = 60 * 1000;
const DEFAULT_DIAGNOSTICS_LIMIT = 50;
const MAX_DIAGNOSTICS_LIMIT = 200;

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
  const adapters = options.adapters ?? createDefaultLspAdapters();
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const brokenCooldownMs = options.brokenCooldownMs ?? DEFAULT_BROKEN_COOLDOWN_MS;
  const stdioFactory = options.createStdioClient ?? createStdioLspClient;
  const emitDiagnostics = options.emitDiagnostics ?? (() => undefined);

  const clients = new Map<string, ActiveClientRecord>();
  const spawning = new Map<string, Promise<LspBackendClient | null>>();
  const broken = new Map<string, BrokenRecord>();
  const projectEpochs = new Map<string, number>();
  let managerDisposed = false;

  const getProjectEpoch = (projectId: string): number => projectEpochs.get(projectId) ?? 0;
  const bumpProjectEpoch = (projectId: string): void => {
    projectEpochs.set(projectId, getProjectEpoch(projectId) + 1);
  };

  const sweepTimer = setInterval(
    () => {
      const now = Date.now();
      for (const [key, rec] of clients.entries()) {
        if (now - rec.lastActivityAt >= idleTimeoutMs) {
          clients.delete(key);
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

  const requireProjectRoot = (projectId: string): string => {
    const root = options.resolveProjectRoot(projectId);
    if (!root) {
      throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
    }
    return root;
  };

  const findAdapterForPath = (filePath: string): LspServerAdapter | null => {
    const ext = extname(filePath).toLowerCase();
    for (const adapter of adapters) {
      if (adapter.extensions.includes(ext)) return adapter;
    }
    return null;
  };

  const resolveSafeFile = async (
    projectRoot: string,
    relativePath: string,
    allowMissing = false,
  ): Promise<{ absolutePath: string; normalizedRelative: string }> => {
    const absolutePath = await resolveProjectPath(
      projectRoot,
      relativePath,
      allowMissing ? { create: true } : undefined,
    );
    const normalizedRelative = relative(projectRoot, absolutePath).replace(/\\/gu, '/');
    return { absolutePath, normalizedRelative };
  };

  const getOrSpawnClient = async (
    projectId: string,
    projectRoot: string,
    absoluteFilePath: string,
  ): Promise<LspBackendClient | null> => {
    if (managerDisposed) return null;
    const adapter = findAdapterForPath(absoluteFilePath);
    if (!adapter) return null;

    const nearestRoot = await adapter.resolveRoot(absoluteFilePath, projectRoot);
    if (!nearestRoot || managerDisposed) return null;

    const key = `${projectId}:${adapter.id}:${nearestRoot}`;
    const existing = clients.get(key);
    if (existing && existing.client.state === 'ready') {
      existing.lastActivityAt = Date.now();
      return existing.client;
    }

    const brokenEntry = broken.get(key);
    if (brokenEntry) {
      if (Date.now() - brokenEntry.failedAt < brokenCooldownMs) {
        return null;
      }
      broken.delete(key);
    }

    const inflight = spawning.get(key);
    if (inflight) {
      return inflight;
    }

    const spawnEpoch = getProjectEpoch(projectId);
    let resolvedBackend: 'stdio' | 'ts-native' = 'stdio';
    let spawnPromise: Promise<LspBackendClient | null> | undefined;
    spawnPromise = (async (): Promise<LspBackendClient | null> => {
      try {
        const spec = await adapter.resolveSpawn(nearestRoot, projectRoot);
        if (!spec || managerDisposed || getProjectEpoch(projectId) !== spawnEpoch) return null;
        resolvedBackend = spec.backend;

        const client = await stdioFactory({
          spec,
          projectId,
          projectRoot,
          onDiagnostics: emitDiagnostics,
          onBroken: (reason) => {
            clients.delete(key);
            if (managerDisposed || getProjectEpoch(projectId) !== spawnEpoch) return;
            broken.set(key, {
              projectId,
              serverId: spec.serverId,
              backend: spec.backend,
              root: relative(projectRoot, nearestRoot).replace(/\\/gu, '/') || '.',
              languageIds: spec.languageIds,
              failedAt: Date.now(),
              reason,
            });
          },
        });

        // If manager or project was disposed while spawning, immediately dispose to prevent leaks.
        if (managerDisposed || getProjectEpoch(projectId) !== spawnEpoch) {
          await client.dispose();
          return null;
        }

        clients.set(key, {
          projectId,
          client,
          lastActivityAt: Date.now(),
        });
        return client;
      } catch (error) {
        if (!managerDisposed && getProjectEpoch(projectId) === spawnEpoch) {
          const reason = error instanceof Error ? error.message : String(error);
          broken.set(key, {
            projectId,
            serverId: adapter.id,
            backend: resolvedBackend,
            root: relative(projectRoot, nearestRoot).replace(/\\/gu, '/') || '.',
            languageIds: adapter.languageIds,
            failedAt: Date.now(),
            reason,
          });
        }
        return null;
      } finally {
        if (spawning.get(key) === spawnPromise) {
          spawning.delete(key);
        }
      }
    })();

    spawning.set(key, spawnPromise);
    return spawnPromise;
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

      return { projectId, servers, totalErrors, totalWarnings };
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
        const client = await getOrSpawnClient(projectId, projectRoot, absolutePath);
        if (client) {
          const list = await client.waitForDiagnostics(
            normalizedRelative,
            query.waitMs ?? 3_000,
            query.signal,
          );
          collected = [...list];
        }
      } else {
        for (const rec of clients.values()) {
          if (rec.projectId !== projectId) continue;
          rec.lastActivityAt = Date.now();
          collected.push(...rec.client.getDiagnostics());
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
      const client = await getOrSpawnClient(projectId, projectRoot, absolutePath);
      if (!client) return [];
      return client.getDefinition(normalizedRelative, line, column, signal);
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
      const client = await getOrSpawnClient(projectId, projectRoot, absolutePath);
      if (!client) return [];
      return client.getReferences(normalizedRelative, line, column, includeDeclaration, signal);
    },

    async getHover(projectId, relativePath, line, column, signal): Promise<LspHoverResult | null> {
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const client = await getOrSpawnClient(projectId, projectRoot, absolutePath);
      if (!client) return null;
      return client.getHover(normalizedRelative, line, column, signal);
    },

    async getDocumentSymbols(
      projectId,
      relativePath,
      signal,
    ): Promise<readonly LspDocumentSymbol[]> {
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const client = await getOrSpawnClient(projectId, projectRoot, absolutePath);
      if (!client || !client.getDocumentSymbols) return [];
      return client.getDocumentSymbols(normalizedRelative, signal);
    },

    async syncDocument(projectId, relativePath, content, version) {
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const client = await getOrSpawnClient(projectId, projectRoot, absolutePath);
      if (!client) return;
      await client.syncDocument(normalizedRelative, content, version);
    },

    async notifySaved(projectId, relativePath, content) {
      const projectRoot = requireProjectRoot(projectId);
      const { absolutePath, normalizedRelative } = await resolveSafeFile(projectRoot, relativePath);
      const client = await getOrSpawnClient(projectId, projectRoot, absolutePath);
      if (!client) return;
      await client.notifySaved(normalizedRelative, content);
    },

    async closeDocument(projectId, relativePath) {
      const projectRoot = requireProjectRoot(projectId);
      // Allow closing already-opened documents even if the file was deleted externally.
      const { normalizedRelative } = await resolveSafeFile(projectRoot, relativePath, true);
      for (const rec of clients.values()) {
        if (rec.projectId !== projectId) continue;
        await rec.client.closeDocument(normalizedRelative);
      }
    },

    async disposeProject(projectId) {
      bumpProjectEpoch(projectId);
      const disposals: Promise<void>[] = [];
      for (const [key, rec] of clients.entries()) {
        if (rec.projectId === projectId) {
          clients.delete(key);
          disposals.push(rec.client.dispose());
        }
      }
      for (const [key, b] of broken.entries()) {
        if (b.projectId === projectId) broken.delete(key);
      }
      await Promise.allSettled(disposals);
    },

    async disposeAll() {
      managerDisposed = true;
      clearInterval(sweepTimer);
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
