/**
 * @file 为方式 A（Web 模式）提供可选的受控桌面桥替身注入。
 * @implementation 通过 page.addInitScript 注入轻量 window.atelierRpc 主题持久化替身（匹配 uiTheme.get / uiTheme.set 真实契约），供需要验证桌面桥前端降级或交互分支的用例按需启用。
 * @updated 2026-12-30T23:10:00+08:00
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
      async invoke(method: string, payload?: unknown): Promise<unknown> {
        if (method === 'uiTheme.get') {
          return persistedTheme;
        }
        if (method === 'uiTheme.set' && typeof payload === 'string') {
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
