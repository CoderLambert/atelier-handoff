/**
 * @file 提供无 Electron 运行期依赖的可信主框架发送方守卫原语。
 * @implementation 仅引用 Electron 类型，校验关停态、窗口存活、主 frame 与可信 origin，供主进程 IPC 与纯 Node 单测共享。
 * @updated 2026-12-03T22:08:00-06:00
 */
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron';

export function isTrustedMainFrameSender(
  event: IpcMainEvent | IpcMainInvokeEvent,
  owner: BrowserWindow | undefined,
  origin: string | undefined,
  isStopping: () => boolean,
): owner is BrowserWindow {
  if (isStopping() || !owner || owner.isDestroyed() || !origin) return false;
  const contents = owner.webContents;
  if (contents.isDestroyed()) return false;
  return (
    event.sender === contents &&
    event.senderFrame !== null &&
    event.senderFrame === contents.mainFrame &&
    event.senderFrame.origin === origin
  );
}

export function createTrustedSenderPredicate(
  getWindow: () => BrowserWindow | undefined,
  getOrigin: () => string | undefined,
  isStopping: () => boolean,
): (event: IpcMainEvent | IpcMainInvokeEvent) => boolean {
  return (event) => isTrustedMainFrameSender(event, getWindow(), getOrigin(), isStopping);
}

export function createTrustedIpcGuard<Connection extends { origin: string }>(
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
  invalidSource: () => string,
) {
  return function assertTrustedIpc(event: IpcMainInvokeEvent) {
    const owner = getWindow();
    const connection = getConnection();
    if (!connection || !isTrustedMainFrameSender(event, owner, connection.origin, isStopping)) {
      throw new Error(invalidSource());
    }
    return { owner, connection };
  };
}
