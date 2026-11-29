/**
 * @file 管理 Vimium 的启动策略、项目分区加载与可信安装入口。
 * @implementation 在完整重启后应用设置，拒绝扩展访问本地工作台服务，不改变 Agent 审批。
 * @updated 2026-11-29T12:00:00+08:00
 */
import {
  dialog,
  ipcMain,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  type Session,
} from 'electron';
import {
  desktopBrowserExtensionChannel,
  desktopBrowserExtensionRequestSchema,
  desktopBrowserExtensionStateSchema,
} from '../../shared/desktop-browser-extension.js';
import { desktopPairingHeader } from '../../shared/desktop-host.js';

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
  const attached = new WeakMap<Session, Promise<void>>();
  const runtime = new Map<string, 'loaded' | 'failed'>();
  let importing = false;

  function attach(projectId: string, target: Session): Promise<void> | undefined {
    if (!startupExtension || !resolveBrowserExtensionEnabled(startup, projectId)) return;
    const previous = attached.get(target);
    if (previous) return previous;
    // Applies to resource requests, including those from an extension background worker.
    target.webRequest.onBeforeRequest(({ url }, callback) => {
      const origin = getOrigin();
      const request = new URL(url);
      const loopback = ['localhost', '127.0.0.1', '[::1]', 'localhost.'].includes(request.hostname);
      callback({ cancel: Boolean(origin && loopback && request.port === new URL(origin).port) });
    });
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

  function bindIpc(
    assertTrusted: (event: IpcMainInvokeEvent) => {
      owner: BrowserWindow;
      connection: { origin: string; pairing: string };
    },
  ) {
    ipcMain.handle(desktopBrowserExtensionChannel, async (event, input: unknown) => {
      const { owner, connection } = assertTrusted(event);
      const request = desktopBrowserExtensionRequestSchema.parse(input);
      const assertCurrent = () => {
        if (assertTrusted(event).connection !== connection)
          throw new Error('Workbench connection changed.');
      };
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
      assertCurrent();
      if (request.action === 'import') {
        if (importing) throw new Error('A Vimium import is already open.');
        importing = true;
        try {
          if (await store.readVimium()) throw new Error('Vimium is already installed.');
          assertCurrent();
          const picked = await dialog.showOpenDialog(owner, { properties: ['openDirectory'] });
          const directory = picked.canceled ? undefined : picked.filePaths[0];
          if (directory) {
            assertCurrent();
            await store.importVimium(directory);
          }
        } finally {
          importing = false;
        }
      } else if (request.action === 'default' || request.action === 'project') {
        if (!(await store.readVimium())) throw new Error('Import Vimium before enabling it.');
        assertCurrent();
        if (request.action === 'default') await store.setDefaultEnabled(request.enabled);
        else await store.setProjectMode(request.projectId, request.mode);
      }
      assertCurrent();
      return getState(request.projectId);
    });
    return () => ipcMain.removeHandler(desktopBrowserExtensionChannel);
  }

  return { initialize, attach, bindIpc };
}
