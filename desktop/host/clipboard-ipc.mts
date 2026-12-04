/**
 * @file 绑定可信工作台的原生剪贴板 IPC。
 * @implementation 复用统一可信来源守卫，经 Electron clipboard 模块写入，规避 Wayland 下渲染进程 navigator.clipboard 被拒或不可用的问题，返回对称清理函数。
 * @updated 2026-12-04T01:40:00+08:00
 */
import { clipboard, ipcMain, type BrowserWindow } from 'electron';
import {
  desktopClipboardChannels,
  desktopClipboardWriteSchema,
} from '../../shared/desktop-clipboard.js';
import { createTrustedIpcGuard } from './trusted-ipc.mjs';
import { desktopT } from './i18n.mjs';

type Connection = { origin: string; pairing: string };

export function createClipboardActions(
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
): { unregister: () => void } {
  const assertTrustedIpc = createTrustedIpcGuard(getWindow, getConnection, isStopping, () =>
    desktopT('host.files.invalidSource'),
  );

  ipcMain.handle(desktopClipboardChannels.writeText, async (event, input: unknown) => {
    assertTrustedIpc(event);
    const parsed = desktopClipboardWriteSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error('剪贴板内容无效或超出长度限制。');
    }
    clipboard.writeText(parsed.data.text);
    assertTrustedIpc(event);
  });

  return {
    unregister: () => {
      ipcMain.removeHandler(desktopClipboardChannels.writeText);
    },
  };
}
