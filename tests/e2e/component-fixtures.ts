/**
 * @file 提供 L2 组件浏览器测试（*.browser.test.ts）专用 Playwright Fixture。
 * @implementation 复用 Playwright 单浏览器实例池与 component-bundle 挂载驱动，自动管理临时 HTTP/WS 服务生命周期与页面错误收集。
 * @updated 2026-12-30T23:25:00+08:00
 */
import { expect, test as base } from '@playwright/test';
import {
  mountComponentBundle,
  type MountComponentBundleOptions,
  type MountedComponentHandle,
} from '#e2e/drivers/component-bundle.js';

export interface ComponentFixtures {
  mountBundle: (options: MountComponentBundleOptions) => Promise<MountedComponentHandle>;
}

export const test = base.extend<ComponentFixtures>({
  mountBundle: async ({ page }, use) => {
    const handles: MountedComponentHandle[] = [];
    await use(async (options) => {
      const handle = await mountComponentBundle(page, options);
      handles.push(handle);
      return handle;
    });

    for (const handle of handles.reverse()) {
      await handle.close();
    }
  },
});

export { expect };
