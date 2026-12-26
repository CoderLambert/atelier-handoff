/**
 * @file 定义顶层 AtelierHostSDK 聚合接口、存储/Worker/UI 子 API 与模块激活签名。
 * @implementation 组合 core、ui-primitives 与 workbench 契约形成冻结版插件运行态 SDK 入口与宿主 React 桥接接口。
 * @updated 2026-12-26T06:08:00-06:00
 */
import type { PluginStorageItem } from '../external-manifest.js';
import type {
  ATELIER_HOST_SDK_VERSION,
  AtelierHostCommandsApi,
  AtelierHostEventsApi,
  OpenPluginSurfaceRequest,
  PluginCommandRegistration,
  PluginDisposeHandle,
  PluginSlotRegistration,
  PluginSurfaceRegistration,
  PluginToastOptions,
} from './core.js';
import type {
  AtelierFileViewerRegistration,
  AtelierHostUiPrimitives,
  AtelierRegisteredFileViewer,
} from './ui-primitives.js';
import type { AtelierHostWorkbenchApi } from './workbench.js';

export interface AtelierHostStorageApi {
  get(key: string, scope?: string): Promise<PluginStorageItem | null>;
  list(scope?: string, prefix?: string): Promise<PluginStorageItem[]>;
  put(key: string, value: unknown, scope?: string): Promise<PluginStorageItem>;
  delete(key: string, scope?: string): Promise<{ deleted: boolean }>;
}

export interface AtelierHostWorkerStreamHandlers<TChunk = unknown, TResult = unknown> {
  onOpened?(): void;
  onChunk(chunk: TChunk): void | Promise<void>;
  onEnd?(result?: TResult): void;
  onError?(error: { readonly code: string; readonly message: string }): void;
}

export interface AtelierHostWorkerStreamSubscription {
  readonly streamId: string;
  cancel(): void;
}

export interface AtelierHostWorkerApi {
  call<TResult = unknown>(
    method: string,
    params?: unknown,
    options?: { projectId?: string | null },
  ): Promise<TResult>;
  openStream<TChunk = unknown, TResult = unknown>(
    method: string,
    params: unknown,
    handlers: AtelierHostWorkerStreamHandlers<TChunk, TResult>,
    options?: { projectId?: string | null },
  ): Promise<AtelierHostWorkerStreamSubscription>;
  onEvent(
    listener: (event: { readonly event: string; readonly payload?: unknown }) => void,
    options?: { projectId?: string | null },
  ): Promise<() => void>;
}

export interface AtelierHostContextApi {
  getActiveProjectId(): string | null;
  onActiveProjectChange(listener: (projectId: string | null) => void): () => void;
}

export interface AtelierHostUiApi {
  registerSlot(registration: PluginSlotRegistration): () => void;
  registerCommand(registration: PluginCommandRegistration): () => void;
  registerSurface(registration: PluginSurfaceRegistration): () => void;
  openSurface(request: OpenPluginSurfaceRequest): string;
  closeSurface(surfaceId: string, resourceKey?: string): void;
  focusSlot?(slot: 'ide-sidebar' | 'ide-bottom-panel', contributionId?: string): boolean;
  registerFileViewer?(registration: AtelierFileViewerRegistration): () => void;
  getFileViewers?(filePath: string): readonly AtelierRegisteredFileViewer[];
  subscribeFileViewers?(listener: () => void): () => void;
  getPreferredFileViewer?(extension: string): string | null;
  setPreferredFileViewer?(extension: string, viewerId: string | null): void;
  toast(options: PluginToastOptions): () => void;
  readonly components: Readonly<AtelierHostUiPrimitives>;
}

export interface AtelierHostSDK {
  readonly sdkVersion: typeof ATELIER_HOST_SDK_VERSION;
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly context: Readonly<AtelierHostContextApi>;
  readonly storage: Readonly<AtelierHostStorageApi>;
  readonly worker: Readonly<AtelierHostWorkerApi>;
  readonly ui: Readonly<AtelierHostUiApi>;
  readonly commands: Readonly<AtelierHostCommandsApi>;
  readonly events: Readonly<AtelierHostEventsApi>;
  readonly workbench: Readonly<AtelierHostWorkbenchApi>;
}

export interface AtelierTrustedPluginModule {
  activate(sdk: AtelierHostSDK): void | PluginDisposeHandle | Promise<void | PluginDisposeHandle>;
  deactivate?(): void | Promise<void>;
}

export interface AtelierPluginReactRuntime {
  readonly React: unknown;
  readonly ReactDOM?: unknown;
  readonly jsxRuntime: unknown;
  readonly jsxDevRuntime: unknown;
}
