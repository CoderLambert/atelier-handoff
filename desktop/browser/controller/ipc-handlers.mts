/**
 * @file 负责原生浏览器控制器的 Electron IPC 通道绑定、可信来源校验与命令分发。
 * @implementation 处理 layout、readDownload 与 command 三条 IPC 通道的鉴权、参数解析和生命周期清理。回收后台页前核对项目、视图归属、接管状态与会话地址。
 * @updated 2027-01-02T13:19:51+08:00
 */
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import {
  desktopBrowserChannels,
  desktopBrowserCommandSchema,
  desktopBrowserLayoutSchema,
  desktopBrowserReadDownloadSchema,
} from '#shared/desktop/browser.js';
import type { BrowserControllerOps } from './types.mjs';

function defaultTrustedSender(
  ops: BrowserControllerOps,
  event: IpcMainEvent | IpcMainInvokeEvent,
): boolean {
  const origin = ops.host.getOrigin();
  const window = ops.host.getWindow();
  if (
    !window ||
    window.isDestroyed() ||
    window.webContents.isDestroyed() ||
    !origin ||
    ops.host.isStopping()
  )
    return false;
  const frame = event.senderFrame;
  return (
    event.sender === window.webContents &&
    frame !== null &&
    frame === window.webContents.mainFrame &&
    frame.origin === origin
  );
}

export function bindControllerIpc(ops: BrowserControllerOps): () => void {
  const { host, runtime, store, downloads } = ops;
  const isTrustedSender = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    host.isTrustedSender ? host.isTrustedSender(event) : defaultTrustedSender(ops, event);

  const onLayout = (event: IpcMainEvent, value: unknown) => {
    if (!isTrustedSender(event)) return;
    const request = desktopBrowserLayoutSchema.safeParse(value);
    if (!request.success) return;
    try {
      ops.show(request.data);
    } catch {
      ops.state(request.data.projectId);
    }
  };

  runtime.ipcMain.on(desktopBrowserChannels.layout, onLayout);

  runtime.ipcMain.handle(desktopBrowserChannels.readDownload, async (event, value: unknown) => {
    if (!isTrustedSender(event)) throw new Error('下载读取来源无效。');
    const { projectId, downloadId } = desktopBrowserReadDownloadSchema.parse(value);
    return downloads.read(projectId, downloadId);
  });

  runtime.ipcMain.handle(
    desktopBrowserChannels.command,
    async (event, value: unknown): Promise<void> => {
      if (!isTrustedSender(event)) throw new Error('浏览器控制来源无效。');
      const request = desktopBrowserCommandSchema.parse(value);
      const { projectId, action } = request;
      if (action === 'state') {
        ops.state(projectId);
        return;
      }
      if (request.action === 'open-download-directory') {
        await downloads.openDirectory();
        return;
      }
      if (request.action === 'open-download') {
        await downloads.openFile(projectId, request.downloadId);
        return;
      }
      if (request.action === 'cancel-download' || request.action === 'reveal-download') {
        if (request.action === 'cancel-download') downloads.cancel(projectId, request.downloadId);
        else await downloads.reveal(projectId, request.downloadId);
        return;
      }
      if (request.action === 'open-external') {
        await runtime.shell.openExternal(ops.siteUrl(request.url));
        return;
      }
      if (ops.isProjectDisabled(projectId)) throw ops.createPluginDisabledError();
      if (request.action === 'open-tab') {
        const destination = ops.siteUrl(request.url);
        const guardKey = Symbol('openTab');
        const guard = { projectId, invalidated: false };
        store.activeDisposalGuards.set(guardKey, guard);
        try {
          const opened = ops.createTab(projectId);
          try {
            if (!store.human.has(opened.id)) await ops.takeControl(projectId, opened.id);
          } catch (error) {
            ops.removeTab(opened);
            if (!ops.isProjectDisabled(projectId) && !guard.invalidated) ops.repaint(projectId);
            throw error;
          }
          if (guard.invalidated || ops.isProjectDisabled(projectId) || !ops.ownsTab(opened)) {
            ops.removeTab(opened);
            throw ops.createPluginDisabledError();
          }
          store.selected.set(projectId, opened.id);
          ops.repaint(projectId);
          await ops.loadTab(opened, destination);
          return;
        } finally {
          store.activeDisposalGuards.delete(guardKey);
        }
      }
      if (request.action === 'new-tab') {
        store.selected.set(projectId, ops.createTab(projectId, { loadDefaultUrl: true }).id);
        ops.repaint(projectId);
        return;
      }
      if (request.action === 'release-wave-tab') {
        const tab = store.tabs.get(request.tabId);
        if (
          !tab ||
          tab.projectId !== projectId ||
          !ops.ownsTab(tab) ||
          tab.busy ||
          store.human.has(tab.id) ||
          store.transferring.has(tab.id) ||
          store.selected.get(projectId) === tab.id ||
          !/^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app\/[\w-]{4,}$/.test(request.url) ||
          ops.tabContents(tab).getURL() !== request.url
        )
          return;
        ops.removeTab(tab);
        ops.repaint(projectId);
        return;
      }
      if (request.action === 'select-tab' || request.action === 'close-tab') {
        const selectedTab = store.tabs.get(request.tabId);
        if (!selectedTab || selectedTab.projectId !== projectId)
          throw new Error('该标签不属于当前项目。');
        if (request.action === 'select-tab') store.selected.set(projectId, selectedTab.id);
        else ops.removeTab(selectedTab);
        ops.repaint(projectId);
        return;
      }
      if (request.action === 'take') {
        const taken = await ops.takeControl(projectId, request.tabId);
        ops.state(projectId, taken);
        return;
      }
      if (request.action === 'release') {
        const released = ops.resolveControlTab(projectId, request.tabId);
        store.human.delete(released.id);
        const currentAgentId = store.agentTarget.get(projectId);
        const currentAgentTab = currentAgentId ? store.tabs.get(currentAgentId) : undefined;
        if (!currentAgentTab || !ops.ownsTab(currentAgentTab) || currentAgentId === released.id) {
          store.agentTarget.set(projectId, released.id);
        }
        released.refs.clear();
        if (
          store.visibleTabs.has(released) &&
          !released.view.webContents.isDestroyed() &&
          released.view.webContents.isFocused()
        )
          ops.hostWindow().webContents.focus();
        ops.state(projectId, released);
        return;
      }
      const tab = ops.getTab(projectId);
      const wc = ops.tabContents(tab);
      if (request.action === 'navigate') {
        const destination = ops.siteUrl(request.url);
        if (!store.human.has(tab.id)) await ops.takeControl(projectId, tab.id);
        await ops.loadTab(tab, destination);
      } else {
        if (!store.human.has(tab.id)) throw new Error('请先接管浏览器。');
        if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
        if (action === 'forward' && wc.navigationHistory.canGoForward())
          wc.navigationHistory.goForward();
        if (action === 'reload') wc.reload();
      }
      ops.state(projectId, tab);
    },
  );

  return () => {
    runtime.ipcMain.removeListener(desktopBrowserChannels.layout, onLayout);
    runtime.ipcMain.removeHandler(desktopBrowserChannels.readDownload);
    runtime.ipcMain.removeHandler(desktopBrowserChannels.command);
  };
}
