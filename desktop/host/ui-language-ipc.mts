/**
 * @file 绑定可信工作台的语言偏好声明式 Typed RPC 路由。
 * @implementation 复用统一 RPC 绑定器校验窗口、连接稳定性和关停状态，并返回对称清理函数。
 * @updated 2026-12-03T22:22:00-06:00
 */
import type { BrowserWindow } from 'electron';
import { uiLanguageRpcContract } from '../../shared/desktop-rpc/ui-language.js';
import { bindTrustedRpcProcedures } from './rpc.mjs';
import type { DesktopUiLanguagePreferences } from './ui-language.mjs';

type Connection = { origin: string };

export function bindUiLanguage(
  preferences: DesktopUiLanguagePreferences,
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
): () => void {
  const { unbind } = bindTrustedRpcProcedures({
    contract: uiLanguageRpcContract,
    getWindow,
    getConnection,
    isStopping,
    handlers: {
      'uiLanguage.get': () => preferences.get(),
      'uiLanguage.set': async (locale, ctx) => {
        const result = await preferences.set(locale, ctx.assertCurrentConnection);
        ctx.assertCurrentConnection();
        return result;
      },
    },
  });
  return unbind;
}
