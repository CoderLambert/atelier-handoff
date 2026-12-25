/**
 * @file 绑定可信工作台的原生剪贴板声明式 Typed RPC 路由。
 * @implementation 复用统一 RPC 绑定器经 Electron clipboard 模块读写系统剪贴板与 Linux 主选区，规避 Wayland 下渲染进程剪贴板不可用问题，并返回对称清理函数。
 * @updated 2026-12-25T18:22:00+08:00
 */
import { clipboard, type BrowserWindow } from 'electron';
import { clipboardRpcContract } from '#shared/desktop-rpc/clipboard.js';
import { desktopT } from '../i18n.mjs';
import { bindTrustedRpcProcedures } from '../rpc/registry.mjs';

type Connection = { origin: string; pairing: string };

export function createClipboardActions(
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
): { unregister: () => void } {
  const { unbind } = bindTrustedRpcProcedures({
    contract: clipboardRpcContract,
    getWindow,
    getConnection,
    isStopping,
    messages: {
      invalidSource: () => desktopT('host.files.invalidSource'),
      invalidInput: () => desktopT('host.clipboard.invalidInput'),
    },
    handlers: {
      'clipboard.writeText': async (input) => {
        await clipboard.writeText(input.text);
        return undefined;
      },
      'clipboard.readText': async (input) => {
        if (input.selection === 'selection') {
          const target = clipboard.selection;
          return target ? target.readText() : '';
        }
        return clipboard.readText();
      },
    },
  });

  return { unregister: unbind };
}
