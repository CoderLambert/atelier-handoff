/**
 * @file 向渲染进程提供受限的桌面能力桥接。
 * @implementation 暴露工作台受限桥接并将主进程核对的滚轮增量路由到对应分屏容器。
 * @updated 2027-01-02T13:58:27+08:00
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  desktopShortcutChannels,
  desktopShortcutRegistrationSchema,
  desktopShortcutUpdateResultSchema,
  type DesktopShortcutsBridge,
} from '../shared/desktop/shortcuts.js';
import {
  desktopBrowserChannels,
  desktopBrowserCommandSchema,
  desktopBrowserDownloadPreviewSchema,
  desktopBrowserLayoutSchema,
  desktopBrowserReadDownloadSchema,
  type DesktopBrowserBridge,
} from '../shared/desktop/browser.js';
import { createDesktopRpcBridge } from '../shared/desktop-rpc/bridge.js';

const rpcBridge = createDesktopRpcBridge(
  (channel, input) => ipcRenderer.invoke(channel, input),
  (channel, listener) => {
    const wrapped = (_event: IpcRendererEvent, payload: unknown) => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
);

const subscribeRpcEvent = rpcBridge.subscribe;
if (!subscribeRpcEvent) {
  throw new Error('Desktop RPC event subscription bridge failed to initialize.');
}

const bridge: DesktopBrowserBridge = {
  layout(projectId, bounds, slots) {
    const request = desktopBrowserLayoutSchema.parse({
      projectId,
      bounds,
      ...(slots ? { slots } : {}),
    });
    ipcRenderer.send(desktopBrowserChannels.layout, request);
  },
  async command(projectId, action, value, expectedUrl) {
    const request = desktopBrowserCommandSchema.parse({
      projectId,
      action,
      ...(action === 'release-wave-tab'
        ? { tabId: value, url: expectedUrl }
        : action === 'select-tab' || action === 'close-tab'
          ? { tabId: value }
          : action === 'take' || action === 'release'
            ? value
              ? { tabId: value }
              : {}
            : action === 'cancel-download' ||
                action === 'reveal-download' ||
                action === 'open-download'
              ? { downloadId: value }
              : action === 'navigate' || action === 'open-tab' || action === 'open-external'
                ? { url: value }
                : {}),
    });
    const response: unknown = await ipcRenderer.invoke(desktopBrowserChannels.command, request);
    if (response !== undefined) throw new Error('浏览器返回了无效响应。');
  },
  async readDownload(projectId, downloadId) {
    const request = desktopBrowserReadDownloadSchema.parse({ projectId, downloadId });
    const response: unknown = await ipcRenderer.invoke(
      desktopBrowserChannels.readDownload,
      request,
    );
    return desktopBrowserDownloadPreviewSchema.parse(response);
  },
  subscribe(callback) {
    return subscribeRpcEvent('browser.state', callback as (payload: unknown) => void);
  },
};

ipcRenderer.on('browser:preview-wheel', (_, id: string, dx: number, dy: number) => {
  const cell = document.querySelector<HTMLElement>(`[data-live-slot-tab-id="${CSS.escape(id)}"]`);
  cell?.closest('.desktop-browser-slot[data-grid]')?.scrollBy(dx, dy);
});
contextBridge.exposeInMainWorld('atelierDesktop', bridge);

const shortcuts: DesktopShortcutsBridge = {
  async update(registration) {
    const request = desktopShortcutRegistrationSchema.parse(registration);
    const response: unknown = await ipcRenderer.invoke(desktopShortcutChannels.update, request);
    desktopShortcutUpdateResultSchema.parse(response);
  },
  onCommand(callback) {
    return subscribeRpcEvent('shortcuts.command', callback as (payload: unknown) => void);
  },
};

contextBridge.exposeInMainWorld('atelierShortcuts', shortcuts);

contextBridge.exposeInMainWorld('atelierRpc', rpcBridge);
