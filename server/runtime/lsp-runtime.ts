/**
 * @file 装配宿主 LSP 运行时、编辑器扩展协调服务与瞬态 SSE 广播桥接。
 * @implementation 将 Store 项目根目录解析、EditorExtensionService 与 lsp.diagnostics / editor-extensions.updated 瞬态 SSE 广播绑定到 LspManager，保持 server/app.ts 精简零膨胀。
 * @updated 2026-12-23T08:36:00-08:00
 */
import {
  customLspToManifest,
  findBuiltinEditorExtensionByLspServerId,
  type CustomLspServerConfig,
} from '#shared/editor-extensions/index.js';
import {
  createEditorExtensionService,
  createSnippetService,
  loadInstalledPluginSnippetPacks,
  type EditorExtensionService,
  type SnippetService,
} from '../modules/editor-extensions/index.js';
import { tmpdir } from 'node:os';
import {
  createDefaultLspAdapters,
  createGenericLspAdapter,
  createLspManager,
  createTailwindCssServerAdapter,
  type LspManager,
} from '../modules/lsp/index.js';
import type { Store } from '../store.js';

export interface LspRuntime extends LspManager {
  readonly editorExtensions: EditorExtensionService;
  readonly snippets: SnippetService;
}

export function resolveStoreProjectRoot(
  store: Pick<Store, 'get'>,
  projectId: string,
): string | null {
  try {
    return store.get('projects', projectId).path;
  } catch {
    return null;
  }
}

export function createLspRuntime(
  store: Pick<Store, 'get' | 'events'> & { readonly directory?: string },
  dataDir?: string,
): LspRuntime {
  const resolveProjectRoot = (projectId: string) => resolveStoreProjectRoot(store, projectId);
  let lspManager: LspManager | null = null;

  const resolvedDataDir = dataDir ?? store.directory ?? tmpdir();
  const buildCustomAdapters = (servers: readonly CustomLspServerConfig[]) =>
    servers.map((server) =>
      createGenericLspAdapter(customLspToManifest(server), {
        dataDir: resolvedDataDir,
        getSettings: (projectId?: string) =>
          editorExtensions.getEffectiveSettings(projectId ?? null, server.id),
      }),
    );
  const editorExtensions = createEditorExtensionService({
    dataDir: resolvedDataDir,
    resolveProjectRoot,
    getLspBridge: () => lspManager,
    onCustomLspChanged: async (servers, changedIds) => {
      if (!lspManager?.setCustomAdapters) return;
      await lspManager.setCustomAdapters(buildCustomAdapters(servers), changedIds);
    },
    emitUpdated: (event) => {
      try {
        store.events.emit('ephemeral', {
          type: 'editor-extensions.updated',
          payload: event,
        });
      } catch {
        // Ignore transient event broadcast errors during shutdown.
      }
    },
  });

  lspManager = createLspManager({
    resolveProjectRoot,
    dataDir: resolvedDataDir,
    adapters: [
      ...createDefaultLspAdapters(undefined, {
        dataDir: resolvedDataDir,
        getSettings: (extensionId, projectId) =>
          editorExtensions.getEffectiveSettings(projectId ?? null, extensionId),
      }),
      createTailwindCssServerAdapter({
        dataDir: resolvedDataDir,
        getSettings: (projectId) =>
          editorExtensions.getEffectiveSettings(projectId ?? null, 'lsp.tailwindcss'),
      }),
    ],
    isServerEnabled: (projectId, serverId) =>
      editorExtensions.isLspServerEnabled(projectId, serverId),
    getServerSettings: (projectId, serverId) => {
      const manifest = findBuiltinEditorExtensionByLspServerId(serverId);
      return editorExtensions.getEffectiveSettings(projectId, manifest?.id ?? serverId);
    },
    onServerStateChange: ({ projectId, serverId }) => {
      try {
        const manifest = findBuiltinEditorExtensionByLspServerId(serverId);
        store.events.emit('ephemeral', {
          type: 'editor-extensions.updated',
          payload: {
            projectId,
            extensionId: manifest?.id ?? serverId,
            reason: 'runtime-state',
            updatedAt: new Date().toISOString(),
          },
        });
      } catch {
        // Ignore transient event broadcast errors during shutdown.
      }
    },
    emitDiagnostics: (event) => {
      try {
        store.events.emit('ephemeral', {
          type: 'lsp.diagnostics',
          payload: {
            projectId: event.projectId,
            path: event.path,
            errorCount: event.errorCount,
            warningCount: event.warningCount,
            diagnostics: event.diagnostics,
          },
        });
      } catch {
        // Ignore transient event broadcast errors during shutdown.
      }
    },
    emitProgress: (event) => {
      try {
        store.events.emit('ephemeral', {
          type: 'lsp.progress',
          payload: event,
        });
      } catch {
        // Ignore transient event broadcast errors during shutdown.
      }
    },
  });

  const initialCustom = editorExtensions.listCustomLspServers();
  if (initialCustom.length > 0 && lspManager.setCustomAdapters) {
    void lspManager.setCustomAdapters(buildCustomAdapters(initialCustom), []);
  }

  const snippets = createSnippetService({
    dataDir: resolvedDataDir,
    resolveProjectRoot,
    listPluginSnippetPacks: () => loadInstalledPluginSnippetPacks(resolvedDataDir),
    broadcast: (event) => {
      try {
        store.events.emit('ephemeral', {
          type: 'editor-extensions.snippets-updated',
          payload: event,
        });
      } catch {
        // Ignore transient event broadcast errors during shutdown.
      }
    },
  });

  return Object.assign(lspManager, { editorExtensions, snippets });
}
