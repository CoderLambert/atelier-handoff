/**
 * @file 管理项目浏览器分区的常驻本地工作台端口隔离守卫、Vimium 启动策略与可信安装入口。
 * @implementation 对所有项目浏览器分区常驻挂载 webRequest.onBeforeRequest 阻断访问本地工作台管理端口，并按重启后生效策略按需加载 Vimium。
 * @updated 2026-12-25T23:57:00-06:00
 */
import type { Session } from 'electron';
import { desktopBrowserExtensionStateSchema } from '#shared/desktop/browser-extension.js';
import { browserExtensionsRpcContract } from '#shared/desktop-rpc/domains/browser-extensions.js';
import { isWorkbenchAdminTarget, tryParseUrl } from '#shared/security/url-guard.js';
import type { TrustedRpcBinder } from '../rpc-types.mjs';
import { desktopPairingHeader } from '#shared/desktop/host.js';

import {
  createBrowserExtensionStore,
  getBrowserExtensionProjectMode,
  resolveBrowserExtensionEnabled,
  type BrowserExtensionPreferences,
  type ManagedVimiumExtension,
} from './extension-store.mjs';

export function createBrowserExtensions(root: string, getOrigin: () => string | undefined) {
  const store = createBrowserExtensionStore(root);
  let startup: BrowserExtensionPreferences = { defaultEnabled: false, projectOverrides: {} };
  let startupExtension: ManagedVimiumExtension | null = null;
  const guardedSessions = new WeakSet<Session>();
  const attached = new WeakMap<Session, Promise<void>>();
  const runtime = new Map<string, 'loaded' | 'failed'>();
  let importing = false;

  function ensureWorkbenchPortGuard(target: Session): void {
    if (guardedSessions.has(target)) return;
    guardedSessions.add(target);
    // Applies to all resource requests across every project browser partition,
    // including subresources and extension background workers, regardless of Vimium state.
    target.webRequest.onBeforeRequest(({ url }, callback) => {
      const parsed = tryParseUrl(url);
      if (!parsed) {
        callback({ cancel: false });
        return;
      }
      callback({ cancel: isWorkbenchAdminTarget(parsed.href, getOrigin()) });
    });
  }

  function attach(projectId: string, target: Session): Promise<void> | undefined {
    ensureWorkbenchPortGuard(target);
    if (!startupExtension || !resolveBrowserExtensionEnabled(startup, projectId)) return;
    const previous = attached.get(target);
    if (previous) return previous;
    const loading = target.extensions
      .loadExtension(startupExtension.directory, { allowFileAccess: false })
      .then(
        () => {
          runtime.set(projectId, 'loaded');
        },
        (error: unknown) => {
          runtime.set(projectId, 'failed');
          console.warn('[browser] Vimium load failed:', error);
        },
      );
    attached.set(target, loading);
    return loading;
  }

  async function getState(projectId: string) {
    const [preferences, installed] = await Promise.all([
      store.readPreferences(),
      store.readVimium(),
    ]);
    const startupEnabled = Boolean(
      startupExtension && resolveBrowserExtensionEnabled(startup, projectId),
    );
    return desktopBrowserExtensionStateSchema.parse({
      version: installed?.version ?? null,
      defaultEnabled: preferences.defaultEnabled,
      projectMode: getBrowserExtensionProjectMode(preferences, projectId),
      startupEnabled,
      restartRequired:
        startupEnabled !==
        Boolean(installed && resolveBrowserExtensionEnabled(preferences, projectId)),
      runtime: runtime.get(projectId) ?? 'not-loaded',
    });
  }

  async function initialize() {
    try {
      [startup, startupExtension] = await Promise.all([
        store.readPreferences(),
        store.readVimium(),
      ]);
    } catch (error) {
      console.warn('[browser] Cannot restore Vimium settings:', error);
    }
  }

  function bindIpc(bindRpc: TrustedRpcBinder<{ origin: string; pairing: string }>) {
    const { unbind } = bindRpc({
      contract: browserExtensionsRpcContract,
      handlers: {
        'browserExtensions.vimium': async (
          request,
          { owner, connection, assertCurrentConnection },
        ) => {
          const project = await fetch(
            new URL(
              `/api/projects/${encodeURIComponent(request.projectId)}/desktop-browser`,
              connection.origin,
            ),
            {
              headers: { [desktopPairingHeader]: connection.pairing },
              redirect: 'error',
              signal: AbortSignal.timeout(5000),
            },
          );
          await project.body?.cancel();
          if (!project.ok) throw new Error('The project is not available.');
          assertCurrentConnection();
          if (request.action === 'import') {
            if (importing) throw new Error('A Vimium import is already open.');
            importing = true;
            try {
              if (await store.readVimium()) throw new Error('Vimium is already installed.');
              assertCurrentConnection();
              const { dialog } = await import('electron');
              const picked = await dialog.showOpenDialog(owner, {
                properties: ['openDirectory'],
              });
              const directory = picked.canceled ? undefined : picked.filePaths[0];
              if (directory) {
                assertCurrentConnection();
                await store.importVimium(directory);
              }
            } finally {
              importing = false;
            }
          } else if (request.action === 'default' || request.action === 'project') {
            if (!(await store.readVimium())) throw new Error('Import Vimium before enabling it.');
            assertCurrentConnection();
            if (request.action === 'default') await store.setDefaultEnabled(request.enabled);
            else await store.setProjectMode(request.projectId, request.mode);
          }
          assertCurrentConnection();
          return getState(request.projectId);
        },
      },
    });
    return unbind;
  }

  return { initialize, attach, bindIpc };
}
