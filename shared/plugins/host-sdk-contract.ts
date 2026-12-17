/**
 * @file 定义 Tier 2 受信宿主扩展（Trusted Host Extension）版本化前端 SDK 与模块激活契约。
 * @implementation 约束插件 ESM 入口的 activate(sdk) 签名、冻结版 AtelierHostSDK 能力边界、Slot 渲染上下文以及宿主单实例 React 桥接全局键名，保持 shared 层零 React 依赖。
 * @updated 2026-12-17T21:45:00+08:00
 */
import type { PluginStorageItem } from './external-manifest.js';
import type { PluginSlotId } from './types.js';

export const ATELIER_HOST_SDK_VERSION = 1 as const;
export const ATELIER_PLUGIN_RUNTIME_GLOBAL = '__ATELIER_PLUGIN_RUNTIME__' as const;
export const ATELIER_PLUGIN_RUNTIME_SHIM_BASE = '/api/plugins/runtime-shims' as const;

export interface PluginDisposable {
  dispose(): void;
}

export type PluginDisposeHandle = PluginDisposable | (() => void);

export interface PluginSlotRenderProps {
  readonly pluginId: string;
  readonly slotId: PluginSlotId;
  readonly contributionId: string;
  readonly projectId: string | null;
}

export type PluginSlotComponent = (props: PluginSlotRenderProps) => unknown;

export interface PluginSlotRegistration {
  readonly id: string;
  readonly slot: PluginSlotId;
  readonly title?: string;
  readonly order?: number;
  readonly render: PluginSlotComponent;
}

export interface PluginCommandRegistration {
  readonly id: string;
  readonly title: string;
  readonly shortcut?: string;
  readonly when?: string;
  readonly run: () => void | Promise<void>;
}

export interface AtelierHostStorageApi {
  get(key: string, scope?: string): Promise<PluginStorageItem | null>;
  list(scope?: string, prefix?: string): Promise<PluginStorageItem[]>;
  put(key: string, value: unknown, scope?: string): Promise<PluginStorageItem>;
  delete(key: string, scope?: string): Promise<{ deleted: boolean }>;
}

export interface AtelierHostWorkerApi {
  call<TResult = unknown>(
    method: string,
    params?: unknown,
    options?: { projectId?: string | null },
  ): Promise<TResult>;
}

export interface AtelierHostContextApi {
  getActiveProjectId(): string | null;
  onActiveProjectChange(listener: (projectId: string | null) => void): () => void;
}

export interface AtelierHostUiApi {
  registerSlot(registration: PluginSlotRegistration): () => void;
  registerCommand(registration: PluginCommandRegistration): () => void;
}

export interface AtelierHostSDK {
  readonly sdkVersion: typeof ATELIER_HOST_SDK_VERSION;
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly context: Readonly<AtelierHostContextApi>;
  readonly storage: Readonly<AtelierHostStorageApi>;
  readonly worker: Readonly<AtelierHostWorkerApi>;
  readonly ui: Readonly<AtelierHostUiApi>;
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
