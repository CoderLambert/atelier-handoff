/**
 * @file 定义 LSP 进程生命周期池的内部记录与公共接口契约。
 * @implementation 供 manager/process-lifecycle.ts 与 manager/pool-operations.ts 共同引用，杜绝内部循环依赖。
 * @updated 2026-12-26T08:20:00-06:00
 */
import type { LspDiagnosticsEvent } from '#shared/lsp/index.js';
import type { ExternalReadRootRegistry } from '../external-locations.js';
import type { LspBackendClient, LspManager, LspServerAdapter } from '../types.js';
import type { createDiagnosticsBucketStore } from '../aggregation.js';
import type { LspProgressTracker } from './progress-tracker.js';

export interface ActiveClientRecord {
  readonly projectId: string;
  readonly client: LspBackendClient;
  lastActivityAt: number;
}

export interface SpawningEntry {
  readonly projectId: string;
  readonly serverId: string;
  backend: 'stdio' | 'ts-native';
  started: boolean;
  readonly root: string;
  readonly languageIds: readonly string[];
  readonly promise: Promise<LspBackendClient | null>;
}

export interface BrokenRecord {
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

export interface LspPoolStateContext {
  readonly clients: Map<string, ActiveClientRecord>;
  readonly spawning: Map<string, SpawningEntry>;
  readonly broken: Map<string, BrokenRecord>;
  readonly customAdaptersMap: Map<string, LspServerAdapter>;
  readonly settingsRevisions: Map<string, number>;
  readonly diagnosticBuckets: ReturnType<typeof createDiagnosticsBucketStore>;
  readonly externalReadRoots: ExternalReadRootRegistry;
  readonly progress: LspProgressTracker;
  readonly sweepTimer: ReturnType<typeof setInterval>;
  readonly brokenCooldownMs: number;
  getAllAdapters(): readonly LspServerAdapter[];
  requireProjectRoot(projectId: string): string;
  isServerEnabled(projectId: string, serverId: string): boolean;
  bumpProjectEpoch(projectId: string): void;
  bumpServerEpoch(projectId: string, serverId: string): void;
  clearAndEmitServerBuckets(projectId: string, serverId: string): void;
  markManagerDisposed(): void;
  emitDiagnostics(event: LspDiagnosticsEvent): void;
}
