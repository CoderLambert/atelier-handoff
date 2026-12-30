/**
 * @file 验证 Electron 桌面模式下真实 preload 桥接与本地目录授权能力（@desktop-only）。
 * @implementation 仅在 project: desktop 下运行，校验 window.atelierDesktop 原生桥接挂载与桌面模式隔离运行时就绪状态，无 Electron 二进制环境自动优雅 skip。
 * @updated 2026-12-30T15:15:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';

test.describe('Desktop native bridge and directory authorization', () => {
  test(
    'mounts real Electron desktop bridge with directory picker capability',
    { tag: '@desktop-only' },
    async ({ appPage, runtime, hostShell, step, captureThemes }) => {
      await step('verify desktop runtime mode and preload bridge availability', async () => {
        expect(runtime.mode).toBe('desktop');
        await hostShell.waitForAppReady();

        const bridgeInfo = await appPage.evaluate(() => {
          const bridge = (
            window as unknown as {
              atelierDesktop?: Record<string, unknown>;
            }
          ).atelierDesktop;
          if (!bridge || typeof bridge !== 'object') {
            return { mounted: false, hasPickDirectory: false };
          }
          return {
            mounted: true,
            hasPickDirectory:
              typeof bridge.pickDirectory === 'function' ||
              typeof bridge.selectDirectory === 'function',
          };
        });

        expect(bridgeInfo.mounted).toBe(true);
        expect(bridgeInfo.hasPickDirectory).toBe(true);
      });

      await captureThemes('desktop-native-shell');
    },
  );
});
