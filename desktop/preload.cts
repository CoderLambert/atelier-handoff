/**
 * @file 向渲染进程提供受限的桌面能力桥接。
 * @implementation 暴露统一声明式 Typed RPC 与事件订阅桥（atelierRpc），并保留原生浏览器槽位（atelierDesktop）与快捷键（atelierShortcuts）专用桥接。
 * @updated 2026-12-03T22:48:00-06:00
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  desktopShortcutChannels,
  desktopShortcutCommandSchema,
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
  desktopBrowserStateSchema,
  type DesktopBrowserBridge,
} from '../shared/desktop/browser.js';
import { createDesktopRpcBridge } from '../shared/desktop-rpc/bridge.js';

const bridge: DesktopBrowserBridge = {
  layout(projectId, bounds) {
    const request = desktopBrowserLayoutSchema.parse({ projectId, bounds });
    ipcRenderer.send(desktopBrowserChannels.layout, request);
  },
  async command(projectId, action, value) {
    const request = desktopBrowserCommandSchema.parse({
      projectId,
      action,
      ...(action === 'select-tab' || action === 'close-tab'
        ? { tabId: value }
        : action === 'cancel-download' || action === 'reveal-download' || action === 'open-download'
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
    if (typeof callback !== 'function') throw new TypeError('浏览器状态订阅需要回调函数。');
    const listener = (_event: IpcRendererEvent, value: unknown) => {
      const state = desktopBrowserStateSchema.safeParse(value);
      if (state.success) callback(state.data);
    };
    ipcRenderer.on(desktopBrowserChannels.state, listener);
    return () => {
      ipcRenderer.removeListener(desktopBrowserChannels.state, listener);
    };
  },
};

contextBridge.exposeInMainWorld('atelierDesktop', bridge);

const shortcuts: DesktopShortcutsBridge = {
  async update(registration) {
    const request = desktopShortcutRegistrationSchema.parse(registration);
    const response: unknown = await ipcRenderer.invoke(desktopShortcutChannels.update, request);
    desktopShortcutUpdateResultSchema.parse(response);
  },
  onCommand(callback) {
    if (typeof callback !== 'function')
      throw new TypeError('A shortcut command callback is required.');
    const listener = (_event: IpcRendererEvent, value: unknown) => {
      const command = desktopShortcutCommandSchema.safeParse(value);
      if (command.success) callback(command.data);
    };
    ipcRenderer.on(desktopShortcutChannels.command, listener);
    return () => ipcRenderer.removeListener(desktopShortcutChannels.command, listener);
  },
};

contextBridge.exposeInMainWorld('atelierShortcuts', shortcuts);

contextBridge.exposeInMainWorld(
  'atelierRpc',
  createDesktopRpcBridge(
    (channel, input) => ipcRenderer.invoke(channel, input),
    (channel, listener) => {
      const wrapped = (_event: IpcRendererEvent, payload: unknown) => listener(payload);
      ipcRenderer.on(channel, wrapped);
      return () => ipcRenderer.removeListener(channel, wrapped);
    },
  ),
);
