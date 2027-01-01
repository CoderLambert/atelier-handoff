/**
 * @file 构造冻结版 AtelierHostSDK 实例供 Tier 2 受信宿主插件使用。
 * @implementation 隔离项目记忆复核组件，封装 context、storage、worker、ui（含 focusSlot）、workbench、commands 与 events 子 API，并施加 disposed 短路与资源绑定保护。
 * @updated 2027-01-01T03:11:25+08:00
 */
import {
  ATELIER_HOST_SDK_VERSION,
  type AtelierHostSDK,
  type InstalledExternalPlugin,
} from '@shared/plugins';
import { callExternalPluginWorker } from '@/use-query/plugins/use-call-plugin-worker';
import { deletePluginStorageItem } from '@/use-query/plugins/use-delete-plugin-storage';
import { fetchPluginStorageItems } from '@/use-query/plugins/use-plugin-storage';
import { fetchPluginStorageItem } from '@/use-query/plugins/use-plugin-storage-item';
import { putPluginStorageItem } from '@/use-query/plugins/use-put-plugin-storage';
import type { HostToastStore } from '@components/ui/toast-store';
import type { PluginDisposableStore } from '@/app/plugins/lifecycle';
import type { PluginSurfaceRegistry } from '@/app/plugins/surfaces/surface-store';
import {
  buildSlotItemKey,
  workbenchNavigationStore,
} from '@/app/plugins/workbench/workbench-navigation-store';
import {
  collectDeferredCommandSummaries,
  getDeferredCommandsForPlugin,
  resolveDeferredCommandActivationEvent,
  type CrossPluginBus,
} from '../cross-plugin-bus';
import type { FileViewerRegistry } from '../file-viewer-registry';
import { bindDisposable } from '../loader-helpers';
import type { TrustedPluginContributionRegistry } from '../slot-registry';
import { HOST_UI_COMPONENTS } from '../ui-primitives';
import { createGuardedWorkbenchSdk } from '../workbench-bridge';
import type { PluginStreamingWsClient } from '../ws-client';
import { projectMemoryPluginId } from '@shared/run/memory';
import { HostRuleReview } from './rule-review';
import { NOOP_DISPOSE } from './types';

export interface FrozenSdkFactoryDeps {
  readonly registry: TrustedPluginContributionRegistry;
  readonly surfaceRegistry: PluginSurfaceRegistry;
  readonly fileViewerRegistry: FileViewerRegistry;
  readonly toastStore: HostToastStore;
  readonly wsClient: PluginStreamingWsClient;
  readonly crossBus: CrossPluginBus;
  readonly getLatestDesired: (pluginId: string) => InstalledExternalPlugin | undefined;
  readonly getLatestDesiredValues: () => Iterable<InstalledExternalPlugin>;
  readonly isPluginActive: (pluginId: string) => boolean;
  readonly getActivePluginIds: () => Iterable<string>;
  readonly activateByEvent: (event: string, pluginId?: string) => Promise<boolean>;
}

export function createFrozenPluginSdk(
  deps: FrozenSdkFactoryDeps,
  plugin: InstalledExternalPlugin,
  disposables: PluginDisposableStore,
): AtelierHostSDK {
  const contextApi = Object.freeze({
    getActiveProjectId: () => deps.registry.getActiveProjectId(),
    onActiveProjectChange: (listener: (projectId: string | null) => void) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return bindDisposable(disposables, deps.registry.onActiveProjectChange(listener));
    },
  });

  const assertActiveSdk = () => {
    if (disposables.isDisposed) {
      throw new Error(`插件「${plugin.id}」SDK 已释放，无法继续调用宿主接口。`);
    }
  };

  const storageApi = Object.freeze({
    get: async (key: string, scope = 'global') => {
      assertActiveSdk();
      return fetchPluginStorageItem(plugin.id, scope, key);
    },
    list: async (scope = 'global', prefix?: string) => {
      assertActiveSdk();
      return fetchPluginStorageItems(plugin.id, scope, { prefix });
    },
    put: async (key: string, value: unknown, scope = 'global') => {
      assertActiveSdk();
      return putPluginStorageItem(plugin.id, scope, key, value);
    },
    delete: async (key: string, scope = 'global') => {
      assertActiveSdk();
      return deletePluginStorageItem(plugin.id, scope, key);
    },
  });

  const resolveScopedProjectId = (options?: { projectId?: string | null }) =>
    options && 'projectId' in options
      ? (options.projectId ?? null)
      : deps.registry.getActiveProjectId();

  const workerApi = Object.freeze({
    call: async <TResult = unknown>(
      method: string,
      params?: unknown,
      options?: { projectId?: string | null },
    ) => {
      assertActiveSdk();
      const projectId = resolveScopedProjectId(options);
      return (await callExternalPluginWorker(plugin.id, method, params, projectId)) as TResult;
    },
    openStream: async <TChunk = unknown, TResult = unknown>(
      method: string,
      params: unknown,
      handlers: Parameters<AtelierHostSDK['worker']['openStream']>[2],
      options?: { projectId?: string | null },
    ) => {
      if (disposables.isDisposed) {
        return Object.freeze({ streamId: '', cancel: NOOP_DISPOSE });
      }
      const projectId = resolveScopedProjectId(options);
      const sub = await deps.wsClient.openStream<TChunk, TResult>(
        plugin.id,
        projectId,
        method,
        params,
        handlers as Parameters<PluginStreamingWsClient['openStream']>[4],
      );
      if (disposables.isDisposed) {
        sub.cancel();
        return Object.freeze({ streamId: sub.streamId, cancel: NOOP_DISPOSE });
      }
      return Object.freeze({
        streamId: sub.streamId,
        cancel: bindDisposable(disposables, () => sub.cancel()),
      });
    },
    onEvent: async (
      listener: Parameters<AtelierHostSDK['worker']['onEvent']>[0],
      options?: { projectId?: string | null },
    ) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      const projectId = resolveScopedProjectId(options);
      const unsub = await deps.wsClient.subscribeEvents(plugin.id, projectId, listener);
      if (disposables.isDisposed) {
        unsub();
        return NOOP_DISPOSE;
      }
      return bindDisposable(disposables, unsub);
    },
  });

  const uiApi = Object.freeze({
    registerSlot: (registration: Parameters<AtelierHostSDK['ui']['registerSlot']>[0]) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return bindDisposable(disposables, deps.registry.registerSlot(plugin.id, registration));
    },
    registerCommand: (registration: Parameters<AtelierHostSDK['ui']['registerCommand']>[0]) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return bindDisposable(disposables, deps.registry.registerCommand(plugin.id, registration));
    },
    registerSurface: (registration: Parameters<AtelierHostSDK['ui']['registerSurface']>[0]) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return bindDisposable(
        disposables,
        deps.surfaceRegistry.registerSurface(plugin.id, registration),
      );
    },
    openSurface: (request: Parameters<AtelierHostSDK['ui']['openSurface']>[0]) => {
      if (disposables.isDisposed) return '';
      const manifestSurface = plugin.manifest.contributes.surfaces?.find(
        (surface) => surface.id === request.surfaceId,
      );
      if (manifestSurface?.placement === 'route') {
        return deps.surfaceRegistry.requestRouteOpen(plugin.id, request);
      }
      return deps.surfaceRegistry.openSurface(plugin.id, request);
    },
    closeSurface: (surfaceId: string, resourceKey?: string) => {
      if (disposables.isDisposed) return;
      deps.surfaceRegistry.closeSurface(plugin.id, surfaceId, resourceKey);
    },
    focusSlot: (slot: 'ide-sidebar' | 'ide-bottom-panel', contributionId?: string) => {
      if (disposables.isDisposed) return false;
      const trimmedId = typeof contributionId === 'string' ? contributionId.trim() : '';
      const targetKey = trimmedId ? buildSlotItemKey(plugin.id, trimmedId) : null;
      if (trimmedId) {
        const registered = deps.registry
          .getSlotItems(slot)
          .some((item) => item.pluginId === plugin.id && item.id === trimmedId);
        if (!registered) return false;
      }
      if (slot === 'ide-bottom-panel') {
        if (targetKey) {
          workbenchNavigationStore.setActiveBottomPanelKey(targetKey);
        }
        workbenchNavigationStore.setBottomPanelOpen(true);
        return true;
      }
      if (slot === 'ide-sidebar') {
        if (targetKey) {
          workbenchNavigationStore.setActiveSidebarKey(targetKey);
        }
        workbenchNavigationStore.setSidebarOpen(true);
        return true;
      }
      return false;
    },
    registerFileViewer: (
      registration: Parameters<NonNullable<AtelierHostSDK['ui']['registerFileViewer']>>[0],
    ) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return bindDisposable(
        disposables,
        deps.fileViewerRegistry.register(
          plugin.id,
          registration,
          grantedPermissions.has('workspace-fs:write'),
        ),
      );
    },
    getFileViewers: (filePath: string) => deps.fileViewerRegistry.getForFile(filePath),
    subscribeFileViewers: (listener: () => void) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return bindDisposable(disposables, deps.fileViewerRegistry.subscribe(listener));
    },
    getPreferredFileViewer: (extension: string) =>
      deps.fileViewerRegistry.getPreferredViewer(extension),
    setPreferredFileViewer: (extension: string, viewerId: string | null) => {
      if (disposables.isDisposed) return;
      deps.fileViewerRegistry.setPreferredViewer(extension, viewerId);
    },
    toast: (options: Parameters<AtelierHostSDK['ui']['toast']>[0]) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return deps.toastStore.show({ ...options, sourcePluginId: plugin.id });
    },
    components:
      plugin.id === projectMemoryPluginId
        ? Object.freeze({ ...HOST_UI_COMPONENTS, RuleReview: HostRuleReview })
        : HOST_UI_COMPONENTS,
  });

  const grantedPermissions = new Set(plugin.grantedPermissions);
  const pluginAbortController = new AbortController();
  disposables.add(() => pluginAbortController.abort());

  const workbenchApi = createGuardedWorkbenchSdk({
    pluginId: plugin.id,
    grantedPermissions,
    isDisposed: () => disposables.isDisposed,
    signal: pluginAbortController.signal,
    registerCleanup: (dispose) => disposables.add(dispose),
    bindDisposable: (dispose) => bindDisposable(disposables, dispose),
    noopDispose: NOOP_DISPOSE,
  });

  const commandsApi: AtelierHostSDK['commands'] = Object.freeze<AtelierHostSDK['commands']>({
    execute: async <TResult = unknown>(qualifiedId: string, args?: unknown) => {
      if (disposables.isDisposed) {
        return { ok: false, reason: 'aborted' } as const;
      }
      return deps.crossBus.executeCommand<TResult>(qualifiedId, args, {
        registry: deps.registry,
        callerPluginId: plugin.id,
        activateByEvent: (event, targetPluginId) => {
          const desired = deps.getLatestDesired(targetPluginId);
          const commandId = event.startsWith('onCommand:') ? event.slice('onCommand:'.length) : '';
          const resolvedEvent =
            desired && commandId
              ? (resolveDeferredCommandActivationEvent(desired, commandId) ?? event)
              : event;
          return deps.activateByEvent(resolvedEvent, targetPluginId);
        },
      });
    },
    isAvailable: (qualifiedId: string) => {
      if (disposables.isDisposed) return false;
      return deps.crossBus.isCommandAvailable(qualifiedId, {
        registry: deps.registry,
        callerPluginId: plugin.id,
        isPluginDeferredCommand: (targetPluginId, commandId) => {
          const desired = deps.getLatestDesired(targetPluginId);
          if (!desired) return false;
          return getDeferredCommandsForPlugin(desired, deps.isPluginActive(desired.id)).some(
            (cmd) => cmd.id === commandId,
          );
        },
      });
    },
    listAvailable: () => {
      if (disposables.isDisposed) return Object.freeze([]);
      return deps.crossBus.listAvailableCommands({
        registry: deps.registry,
        callerPluginId: plugin.id,
        deferredCommands: collectDeferredCommandSummaries(
          deps.getLatestDesiredValues(),
          new Set(deps.getActivePluginIds()),
        ),
      });
    },
  });

  const eventsApi: AtelierHostSDK['events'] = Object.freeze<AtelierHostSDK['events']>({
    emit: (eventName: string, payload?: unknown) => {
      if (disposables.isDisposed) return;
      deps.crossBus.emitEvent(plugin.id, eventName, payload);
    },
    on: (qualifiedEvent, listener) => {
      if (disposables.isDisposed) return NOOP_DISPOSE;
      return bindDisposable(
        disposables,
        deps.crossBus.onEvent(qualifiedEvent, listener, { subscriberPluginId: plugin.id }),
      );
    },
  });

  return Object.freeze({
    sdkVersion: ATELIER_HOST_SDK_VERSION,
    pluginId: plugin.id,
    pluginVersion: plugin.manifest.version,
    context: contextApi,
    storage: storageApi,
    worker: workerApi,
    ui: uiApi,
    commands: commandsApi,
    events: eventsApi,
    workbench: workbenchApi,
  });
}
