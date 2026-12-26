/**
 * @file Tier 2 受信宿主扩展加载器的公共类型与纯工具函数。
 * @implementation 定义同步输入、激活条目、客户端诊断指标与构造选项，并提供默认 ESM 导入器、页面刷新回调与错误文本截断辅助。
 * @updated 2026-12-26T06:50:00-08:00
 */
import type {
  AtelierTrustedPluginModule,
  InstalledExternalPlugin,
  PluginClientInactiveReason,
} from '@shared/plugins';
import type { HostToastStore } from '@components/ui/toast-store';
import type { PluginDisposableStore } from '@/app/plugins/lifecycle';
import type { PluginSurfaceRegistry } from '@/app/plugins/surfaces/surface-store';
import type { CrossPluginBus } from '../cross-plugin-bus';
import type { FileViewerRegistry } from '../file-viewer-registry';
import type { TrustedPluginContributionRegistry } from '../slot-registry';
import type { PluginStreamingWsClient } from '../ws-client';

export interface TrustedPluginSyncTarget {
  readonly plugin: InstalledExternalPlugin;
  readonly enabled: boolean;
  readonly enabledInAnyScope?: boolean;
}

export interface TrustedPluginSyncInput {
  readonly allowTrustedHostPlugins: boolean;
  readonly targets: readonly TrustedPluginSyncTarget[];
  readonly activeProjectId: string | null;
  readonly isStreamingRun: boolean;
}

export interface ActiveTrustedPluginEntry {
  readonly pluginId: string;
  readonly digest: string;
  readonly module: AtelierTrustedPluginModule;
  readonly disposables: PluginDisposableStore;
}

export type TrustedModuleImporter = (url: string) => Promise<AtelierTrustedPluginModule>;

export interface IncompatiblePluginInfo {
  readonly requiredRange: string;
  readonly hostVersion: string;
  readonly reason: string;
}

export interface DeferredCommandDisposer {
  readonly digest: string;
  readonly dispose: () => void;
}

export interface ClientPluginMetrics {
  digest: string;
  coldActivationMs: number | null;
  activationCount: number;
  lastError: string | null;
}

export interface TrustedHostPluginLoaderOptions {
  registry?: TrustedPluginContributionRegistry;
  surfaceRegistry?: PluginSurfaceRegistry;
  fileViewerRegistry?: FileViewerRegistry;
  toastStore?: HostToastStore;
  wsClient?: PluginStreamingWsClient;
  crossBus?: CrossPluginBus;
  importModule?: TrustedModuleImporter;
  onRequestReload?: () => void;
  deactivateTimeoutMs?: number;
  hostVersion?: string;
  nowMs?: () => number;
}

export const NOOP_DISPOSE = () => {};
const MAX_CLIENT_DIAGNOSTIC_ERROR_LENGTH = 200;

export const defaultImporter: TrustedModuleImporter = async (url) => {
  const loaded: unknown = await import(/* @vite-ignore */ url);
  return loaded as AtelierTrustedPluginModule;
};

export const defaultReload = () => {
  if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload();
  }
};

export const defaultNowMs = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

export function formatDiagnosticError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const normalized = raw.replace(/\s+/g, ' ').trim() || 'Unknown activation error';
  if (normalized.length <= MAX_CLIENT_DIAGNOSTIC_ERROR_LENGTH) return normalized;
  return `${normalized.slice(0, MAX_CLIENT_DIAGNOSTIC_ERROR_LENGTH - 1)}…`;
}

export interface TrustedLoaderRuntimeState {
  readonly active: Map<string, ActiveTrustedPluginEntry>;
  readonly clientMetrics: Map<string, ClientPluginMetrics>;
  readonly inflight: Map<string, Promise<void>>;
  readonly unloading: Map<string, Promise<void>>;
  readonly loadedRealmDigests: Map<string, string>;
  readonly failedDigests: Map<string, string>;
  inactiveReasonById: Map<string, PluginClientInactiveReason>;
  incompatibleById: Map<string, IncompatiblePluginInfo>;
  readonly demandedPluginIds: Set<string>;
  readonly triggeredEvents: Set<string>;
  readonly deferredCommandDisposers: Map<string, DeferredCommandDisposer>;
  readonly prevEnabledById: Map<string, boolean>;
  readonly prevEnabledInAnyScopeById: Map<string, boolean>;
  prevActiveProjectId: string | null | undefined;
  latestDesiredById: Map<string, InstalledExternalPlugin>;
  syncedOnce: boolean;
  latestAllowTrustedHostPlugins: boolean;
  latestIsStreamingRun: boolean;
  syncEpoch: number;
  pendingReload: boolean;
  reloadTriggered: boolean;
}

export function createTrustedLoaderState(): TrustedLoaderRuntimeState {
  return {
    active: new Map(),
    clientMetrics: new Map(),
    inflight: new Map(),
    unloading: new Map(),
    loadedRealmDigests: new Map(),
    failedDigests: new Map(),
    inactiveReasonById: new Map(),
    incompatibleById: new Map(),
    demandedPluginIds: new Set(),
    triggeredEvents: new Set(),
    deferredCommandDisposers: new Map(),
    prevEnabledById: new Map(),
    prevEnabledInAnyScopeById: new Map(),
    prevActiveProjectId: undefined,
    latestDesiredById: new Map(),
    syncedOnce: false,
    latestAllowTrustedHostPlugins: false,
    latestIsStreamingRun: false,
    syncEpoch: 0,
    pendingReload: false,
    reloadTriggered: false,
  };
}

export function resetTrustedLoaderState(s: TrustedLoaderRuntimeState): void {
  s.syncEpoch += 1;
  s.latestAllowTrustedHostPlugins = false;
  s.latestIsStreamingRun = false;
  s.syncedOnce = false;
  s.pendingReload = false;
  s.reloadTriggered = false;
  s.prevActiveProjectId = undefined;
  s.latestDesiredById = new Map();
  s.loadedRealmDigests.clear();
  s.prevEnabledById.clear();
  s.prevEnabledInAnyScopeById.clear();
  s.failedDigests.clear();
  s.incompatibleById.clear();
  s.inactiveReasonById.clear();
  s.clientMetrics.clear();
  s.demandedPluginIds.clear();
  s.triggeredEvents.clear();
  for (const entry of s.deferredCommandDisposers.values()) entry.dispose();
  s.deferredCommandDisposers.clear();
}
