/**
 * @file 绑定可信工作台的界面主题偏好声明式 Typed RPC 路由。
 * @implementation 复用统一 RPC 绑定器并在保存后同步更新窗口背景色，返回对称清理函数。
 * @updated 2026-12-03T22:22:00-06:00
 */
import type { BrowserWindow } from 'electron';
import { uiThemeBackgroundColors } from '../../../shared/desktop/ui-theme.js';
import { uiThemeRpcContract } from '../../../shared/desktop-rpc/ui-theme.js';
import { bindTrustedRpcProcedures } from '../rpc/registry.mjs';
import type { DesktopUiThemePreferences } from './theme.mjs';

type Connection = { origin: string };

export function bindUiTheme(
  preferences: DesktopUiThemePreferences,
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
): () => void {
  const { unbind } = bindTrustedRpcProcedures({
    contract: uiThemeRpcContract,
    getWindow,
    getConnection,
    isStopping,
    handlers: {
      'uiTheme.get': () => preferences.get(),
      'uiTheme.set': async (theme, ctx) => {
        const result = await preferences.set(theme, ctx.assertCurrentConnection);
        ctx.assertCurrentConnection();
        ctx.owner.setBackgroundColor(uiThemeBackgroundColors[result]);
        return result;
      },
    },
  });
  return unbind;
}
