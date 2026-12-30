/**
 * @file 为方式 A（Web 模式）提供可选的受控桌面桥替身注入。
 * @implementation 通过 page.addInitScript 注入轻量 window.atelierRpc 主题持久化替身，供需要验证桌面桥前端降级或交互分支的用例按需启用。
 * @updated 2026-12-30T14:40:00+08:00
 */
import type { Page } from '@playwright/test';
import type { BridgeStubSpec } from '#e2e/contracts/runtime.js';
import { defaultUiTheme } from '#shared/desktop/ui/theme.js';

export async function installDesktopBridgeStub(
  page: Page,
  spec: BridgeStubSpec = {},
): Promise<void> {
  const initialTheme = spec.initialTheme ?? defaultUiTheme;
  await page.addInitScript((seedTheme: string) => {
    let persistedTheme = seedTheme;
    const stubRpc = {
      async invoke(channel: string, payload?: unknown): Promise<unknown> {
        if (channel === 'atelier-ui-theme:get') {
          return persistedTheme;
        }
        if (channel === 'atelier-ui-theme:set' && typeof payload === 'string') {
          persistedTheme = payload;
          return persistedTheme;
        }
        return undefined;
      },
      subscribe(): () => void {
        return () => {};
      },
    };
    Object.defineProperty(window, 'atelierRpc', {
      value: stubRpc,
      configurable: true,
      writable: true,
    });
  }, initialTheme);
}
