/**
 * @file 实现外部插件沙箱 iframe 的 MessageChannel Bridge 宿主协议处理器。
 * @implementation 采集工作台主题变量与上下文，经专用 MessagePort 分发受控 storage/toast/worker RPC 并推送主题、上下文及存储实时更新，全程不暴露宿主凭据或同源特权。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { githubPluginVersionKey } from '@shared/plugins/external-manifest';
import {
  ATELIER_PLUGIN_INIT_MESSAGE_TYPE,
  ATELIER_PLUGIN_SDK_PROTOCOL_VERSION,
  pluginBridgeRpcRequestSchema,
  type InstalledExternalPlugin,
  type PluginBridgeContext,
  type PluginBridgeHostEvent,
  type PluginBridgeInitMessage,
  type PluginBridgeRpcResponse,
} from '@shared/plugins';
import { ApiError } from '@/api/client';
import {
  fetchPluginStorageItems,
  pluginStorageScopeForProject,
} from '@/use-query/plugins/use-plugin-storage';
import { fetchPluginStorageItem } from '@/use-query/plugins/use-plugin-storage-item';
import { putPluginStorageItem } from '@/use-query/plugins/use-put-plugin-storage';
import { deletePluginStorageItem } from '@/use-query/plugins/use-delete-plugin-storage';
import { callExternalPluginWorker } from '@/use-query/plugins/use-call-plugin-worker';

const THEME_CSS_VAR_NAMES = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--primary',
  '--primary-foreground',
  '--secondary',
  '--secondary-foreground',
  '--muted',
  '--muted-foreground',
  '--accent',
  '--accent-foreground',
  '--destructive',
  '--border',
  '--input',
  '--ring',
  '--radius',
] as const;

export function collectThemeCssVars(): {
  theme: 'light' | 'dark';
  cssVars: Record<string, string>;
} {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { theme: 'light', cssVars: {} };
  }
  const root = document.documentElement;
  const styles = window.getComputedStyle(root);
  const theme: 'light' | 'dark' =
    root.classList.contains('dark') || styles.colorScheme.includes('dark') ? 'dark' : 'light';
  const cssVars: Record<string, string> = {};
  for (const name of THEME_CSS_VAR_NAMES) {
    // Prefer Atelier's canonical --ui-* tokens because legacy aliases like --muted map to text colors.
    const uiToken = `--ui-${name.slice(2)}`;
    const value = styles.getPropertyValue(uiToken).trim() || styles.getPropertyValue(name).trim();
    if (value) cssVars[name] = value;
  }
  // Forward any --ui-* variables declared on :root as well.
  for (let i = 0; i < styles.length; i++) {
    const prop = styles[i];
    if (prop && prop.startsWith('--ui-')) {
      const value = styles.getPropertyValue(prop).trim();
      if (value) cssVars[prop] = value;
    }
  }
  return { theme, cssVars };
}

export function resolveExternalPluginAssetUrl(installed: InstalledExternalPlugin): string {
  const versionKey =
    installed.source.kind === 'github'
      ? githubPluginVersionKey(installed.source, installed.packageDigest)
      : 'local';
  const entrySegments = installed.manifest.uiEntry.split('/').map(encodeURIComponent).join('/');
  const cacheBust = encodeURIComponent(installed.updatedAt);
  return `/plugin-assets/${encodeURIComponent(installed.id)}/${encodeURIComponent(versionKey)}/${entrySegments}?v=${cacheBust}`;
}

export interface PluginBridgeHostHandlers {
  listStorage?(scope: string, prefix?: string): Promise<unknown>;
  getStorage?(scope: string, key: string): Promise<unknown>;
  putStorage?(scope: string, key: string, value: unknown): Promise<unknown>;
  deleteStorage?(scope: string, key: string): Promise<unknown>;
  callWorker?(method: string, args: unknown, projectId: string | null): Promise<unknown>;
  showToast?(message: string, variant: 'info' | 'success' | 'error'): void;
}

export interface PluginBridgeSession {
  attach(targetWindow: MessageEventSource | Window): void;
  pushEvent(event: PluginBridgeHostEvent): void;
  updateContext(next: PluginBridgeContext): void;
  dispose(): void;
}

export function createPluginBridgeSession(options: {
  initialContext: PluginBridgeContext;
  handlers?: PluginBridgeHostHandlers;
}): PluginBridgeSession {
  let context = options.initialContext;
  let disposed = false;
  let port1: MessagePort | undefined;

  const handlers = options.handlers;

  function resolveScope(scopeMode: 'project' | 'global'): string {
    return scopeMode === 'global' ? 'global' : pluginStorageScopeForProject(context.projectId);
  }

  async function handleRpc(raw: unknown): Promise<PluginBridgeRpcResponse | undefined> {
    const parsed = pluginBridgeRpcRequestSchema.safeParse(raw);
    if (!parsed.success) return undefined;
    const req = parsed.data;
    try {
      let result: unknown;
      switch (req.method) {
        case 'context.get':
          result = context;
          break;
        case 'storage.list': {
          const scope = resolveScope(req.params?.scope ?? 'project');
          result = handlers?.listStorage
            ? await handlers.listStorage(scope, req.params?.prefix)
            : await fetchPluginStorageItems(context.pluginId, scope, {
                prefix: req.params?.prefix,
              });
          break;
        }
        case 'storage.get': {
          const scope = resolveScope(req.params.scope);
          result = handlers?.getStorage
            ? await handlers.getStorage(scope, req.params.key)
            : await fetchPluginStorageItem(context.pluginId, scope, req.params.key);
          break;
        }
        case 'storage.put': {
          const scope = resolveScope(req.params.scope);
          result = handlers?.putStorage
            ? await handlers.putStorage(scope, req.params.key, req.params.value)
            : await putPluginStorageItem(context.pluginId, scope, req.params.key, req.params.value);
          break;
        }
        case 'storage.delete': {
          const scope = resolveScope(req.params.scope);
          result = handlers?.deleteStorage
            ? await handlers.deleteStorage(scope, req.params.key)
            : await deletePluginStorageItem(context.pluginId, scope, req.params.key);
          break;
        }
        case 'toast.show':
          handlers?.showToast?.(req.params.message, req.params.variant);
          result = { shown: true };
          break;
        case 'worker.call':
          result = handlers?.callWorker
            ? await handlers.callWorker(req.params.method, req.params.args, context.projectId)
            : await callExternalPluginWorker(
                context.pluginId,
                req.params.method,
                req.params.args,
                context.projectId,
              );
          break;
      }
      return { kind: 'rpc-response', id: req.id, ok: true, result };
    } catch (error) {
      const code = error instanceof ApiError ? (error.code ?? 'BRIDGE_ERROR') : 'BRIDGE_ERROR';
      const message = error instanceof Error ? error.message : 'Plugin bridge request failed.';
      return { kind: 'rpc-response', id: req.id, ok: false, error: { code, message } };
    }
  }

  function attach(targetWindow: Window): void {
    if (disposed) return;
    port1?.close();
    const channel = new MessageChannel();
    port1 = channel.port1;
    port1.onmessage = (event) => {
      if (disposed) return;
      void handleRpc(event.data).then((response) => {
        if (!disposed && response && port1 === channel.port1) {
          port1.postMessage(response);
        }
      });
    };
    port1.start();

    const initMessage: PluginBridgeInitMessage = {
      type: ATELIER_PLUGIN_INIT_MESSAGE_TYPE,
      protocolVersion: ATELIER_PLUGIN_SDK_PROTOCOL_VERSION,
      context,
    };
    // Sandboxed iframe without allow-same-origin has opaque origin "null", so targetOrigin must be '*';
    // subsequent traffic is exclusively bound to the transferred MessagePort.
    targetWindow.postMessage(initMessage, '*', [channel.port2]);
  }

  function pushEvent(event: PluginBridgeHostEvent): void {
    if (disposed || !port1) return;
    port1.postMessage(event);
  }

  function updateContext(next: PluginBridgeContext): void {
    context = next;
    pushEvent({ kind: 'host-event', event: 'context.changed', payload: next });
  }

  function dispose(): void {
    disposed = true;
    port1?.close();
    port1 = undefined;
  }

  return { attach, pushEvent, updateContext, dispose };
}
