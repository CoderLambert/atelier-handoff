/**
 * @file 验证 Electron 桌面模式下真实 preload 桥接与 Typed RPC 通道可用性（@desktop-only）。
 * @implementation 仅在 project: desktop 下运行，校验 window.atelierDesktop 与 window.atelierRpc 真实挂载并执行 uiTheme.get IPC 往返，无 Electron 二进制环境自动优雅 skip。
 * @updated 2026-12-30T23:12:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';
import { allUiThemes } from '#shared/desktop/ui/theme.js';

test.describe('Desktop native preload bridge and Typed RPC', () => {
  test(
    'mounts real Electron atelierDesktop and atelierRpc bridges with working IPC round-trip',
    { tag: '@desktop-only' },
    async ({ appPage, runtime, hostShell, step, captureThemes }) => {
      await step('verify desktop runtime mode and real preload bridges', async () => {
        expect(runtime.mode).toBe('desktop');
        await hostShell.waitForAppReady();

        const bridgeInfo = await appPage.evaluate(async () => {
          const desktopWin = window as unknown as {
            atelierDesktop?: Record<string, unknown>;
            atelierRpc?: {
              invoke?: (method: string, input?: unknown) => Promise<unknown>;
              subscribe?: (event: string, listener: (payload: unknown) => void) => () => void;
            };
          };
          const desktop = desktopWin.atelierDesktop;
          const rpc = desktopWin.atelierRpc;
          const hasDesktopBridge =
            Boolean(desktop && typeof desktop === 'object') &&
            typeof desktop?.layout === 'function' &&
            typeof desktop?.command === 'function' &&
            typeof desktop?.subscribe === 'function';
          const hasRpcBridge =
            Boolean(rpc && typeof rpc === 'object') &&
            typeof rpc?.invoke === 'function' &&
            typeof rpc?.subscribe === 'function';

          const rpcTheme =
            hasRpcBridge && rpc?.invoke ? await rpc.invoke('uiTheme.get') : undefined;

          return {
            hasDesktopBridge,
            hasRpcBridge,
            rpcTheme,
          };
        });

        expect(bridgeInfo.hasDesktopBridge).toBe(true);
        expect(bridgeInfo.hasRpcBridge).toBe(true);
        expect(allUiThemes).toContain(bridgeInfo.rpcTheme);
      });

      await captureThemes('desktop-native-shell');
    },
  );
});
