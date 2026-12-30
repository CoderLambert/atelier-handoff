/**
 * @file 提供 L2 组件浏览器测试（*.browser.test.ts）专用 Playwright Fixture。
 * @implementation 复用 Playwright 单浏览器实例池与 component-bundle 挂载驱动，提供声明式 apiRouter、自动资源清理及 teardown 阶段默认 pageErrors 零容忍守卫（支持 allowPageErrors 显式放行）。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test as base } from '@playwright/test';
import { createMockApiRouter, type MockApiRouter } from '#e2e/component/mock-api-router.js';
import {
  mountComponentBundle,
  type MountComponentBundleOptions,
  type MountedComponentHandle,
} from '#e2e/drivers/component-bundle.js';

interface PageErrorAllowance {
  allowAll: boolean;
  readonly patterns: RegExp[];
}

export interface ComponentFixtures {
  readonly mountBundle: (options: MountComponentBundleOptions) => Promise<MountedComponentHandle>;
  readonly apiRouter: MockApiRouter;
  readonly allowPageErrors: (pattern?: RegExp) => void;
}

interface InternalComponentFixtures {
  readonly _pageErrorAllowance: PageErrorAllowance;
}

export const test = base.extend<ComponentFixtures & InternalComponentFixtures>({
  _pageErrorAllowance: async ({}, use) => {
    await use({ allowAll: false, patterns: [] });
  },

  apiRouter: async ({}, use) => {
    const router = createMockApiRouter();
    try {
      await use(router);
    } finally {
      router.close();
    }
  },

  allowPageErrors: async ({ _pageErrorAllowance }, use) => {
    await use((pattern?: RegExp) => {
      if (!pattern) {
        _pageErrorAllowance.allowAll = true;
      } else {
        _pageErrorAllowance.patterns.push(pattern);
      }
    });
  },

  mountBundle: async ({ page, _pageErrorAllowance }, use, testInfo) => {
    const handles: MountedComponentHandle[] = [];

    try {
      await use(async (options) => {
        const handle = await mountComponentBundle(page, options);
        handles.push(handle);
        return handle;
      });

      if (!_pageErrorAllowance.allowAll && testInfo.status === testInfo.expectedStatus) {
        const unexpected = handles
          .flatMap((handle) => handle.pageErrors)
          .filter(
            (message) => !_pageErrorAllowance.patterns.some((pattern) => pattern.test(message)),
          );
        expect(unexpected, 'Unexpected uncaught pageerror(s) during component test').toEqual([]);
      }
    } finally {
      for (const handle of handles.reverse()) {
        await handle.close();
      }
    }
  },
});

export { expect };
