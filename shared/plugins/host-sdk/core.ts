/**
 * @file 定义 Tier 2 受信宿主扩展核心常量、生命周期句柄与 Slot/Command/Event/Surface/Toast 契约。
 * @implementation 提供版本常量、PluginDisposeHandle 以及跨插件命令、事件、槽位与表面注册类型，保持 shared 层零 React 依赖。
 * @updated 2026-12-26T06:08:00-06:00
 */
import type { PluginIconName, PluginSlotId, PluginSurfaceHostGroup } from '../types.js';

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
  readonly label?: string;
  readonly icon?: PluginIconName;
  readonly order?: number;
  readonly keepAlive?: boolean;
  readonly projectScoped?: boolean;
  readonly badge?: () => number | string | null;
  readonly render: PluginSlotComponent;
}

export interface PluginCommandRegistration {
  readonly id: string;
  readonly title: string;
  readonly titleZh?: string;
  readonly description?: string;
  readonly descriptionZh?: string;
  readonly shortcut?: string;
  readonly when?: string;
  readonly run: (args?: unknown) => unknown | Promise<unknown>;
}

export type PluginCommandExecuteFailureReason =
  | 'unavailable'
  | 'invalid-id'
  | 'aborted'
  | 'execution-error';

export type PluginCommandExecuteResult<TResult = unknown> =
  | { readonly ok: true; readonly data?: TResult }
  | {
      readonly ok: false;
      readonly reason: PluginCommandExecuteFailureReason;
      readonly message?: string;
    };

export interface QualifiedPluginCommandSummary {
  readonly qualifiedId: string;
  readonly pluginId: string;
  readonly commandId: string;
  readonly title: string;
  readonly shortcut?: string;
  readonly when?: string;
}

export interface AtelierHostCommandsApi {
  execute<TResult = unknown>(
    qualifiedId: string,
    args?: unknown,
  ): Promise<PluginCommandExecuteResult<TResult>>;
  isAvailable(qualifiedId: string): boolean;
  listAvailable(): readonly QualifiedPluginCommandSummary[];
}

export interface PluginCrossEventMeta {
  readonly sourcePluginId: string;
  readonly event: string;
  readonly qualifiedEvent: string;
}

export interface AtelierHostEventsApi {
  emit(eventName: string, payload?: unknown): void;
  on(
    qualifiedEvent: string,
    listener: (payload: unknown, meta: PluginCrossEventMeta) => void,
  ): () => void;
}

export interface PluginSurfaceRenderProps {
  readonly pluginId: string;
  readonly surfaceId: string;
  readonly resourceKey: string;
  readonly title: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly projectId: string | null;
  readonly refreshSeq: number;
  readonly close: () => void;
}

export type PluginSurfaceComponent = (props: PluginSurfaceRenderProps) => unknown;

export interface PluginSurfaceRegistration {
  readonly id: string;
  readonly title: string;
  readonly icon?: string;
  readonly singleton?: boolean;
  readonly hostGroup?: PluginSurfaceHostGroup;
  readonly render: PluginSurfaceComponent;
}

export interface OpenPluginSurfaceRequest {
  readonly surfaceId: string;
  readonly resourceKey?: string;
  readonly title?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface PluginToastOptions {
  readonly message: string;
  readonly tone?: 'info' | 'success' | 'warning' | 'error';
  readonly detail?: string;
  readonly durationMs?: number;
}
