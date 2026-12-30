/**
 * @file 组合双模式（Web / Desktop）Playwright Fixtures，统一运行时、数据种子、运行期守卫与页面对象装配。
 * @implementation Worker 级按 project 选项启动 Web 或 Electron 运行时；在缺失 Electron 二进制的沙盒环境中自动优雅 skip desktop 用例并输出清晰原因。
 * @updated 2026-12-30T15:25:00+08:00
 */
import { test as base, expect, mergeTests, type Page } from '@playwright/test';
import type { RuntimeGuardController, ThemeCaptureList } from '#e2e/contracts/evidence.js';
import type {
  BridgeStubSpec,
  E2EMode,
  RuntimeHandle,
  SeedProjectOptions,
  WorkspaceSeed,
} from '#e2e/contracts/runtime.js';
import { installDesktopBridgeStub } from '#e2e/drivers/bridge-stub.js';
import { probeElectronAvailability, startElectronRuntime } from '#e2e/drivers/electron-runtime.js';
import { startWebRuntime } from '#e2e/drivers/web-runtime.js';
import { createStepRunner, type StepRunner } from '#e2e/evidence/step-runner.js';
import { captureThemesEvidence } from '#e2e/evidence/theme-capture.js';
import { attachRuntimeGuards } from '#e2e/guards/runtime-guards.js';
import { seedLocalPlugin } from '#e2e/seeding/plugin-seed.js';
import { seedIsolatedProject } from '#e2e/seeding/project-seed.js';
import { HostShellSurface } from '#e2e/surfaces/host-shell.js';
import { ApiStudioSurface } from '#e2e/surfaces/plugins/api-studio.js';
import { ProjectMemorySurface } from '#e2e/surfaces/plugins/project-memory.js';
import type { ExternalPluginInstallResponse } from '#shared/plugins/external-api.js';

interface E2EWorkerFixtures {
  e2eMode: E2EMode;
  e2eRuntime: RuntimeHandle | null;
  e2eSkipReason: string | null;
}

interface E2ETestFixtures {
  runtime: RuntimeHandle;
  appPage: Page;
  runtimeGuards: RuntimeGuardController;
  step: StepRunner;
  captureThemes: (label: string, themes?: ThemeCaptureList) => Promise<void>;
  seedProject: (options?: SeedProjectOptions) => Promise<WorkspaceSeed>;
  seedPlugin: (pluginDirName: string) => Promise<ExternalPluginInstallResponse>;
  stubDesktopBridge: (spec: BridgeStubSpec) => Promise<void>;
  hostShell: HostShellSurface;
  projectMemory: ProjectMemorySurface;
  apiStudio: ApiStudioSurface;
}

const runtimeFixtures = base.extend<{ runtime: RuntimeHandle; appPage: Page }, E2EWorkerFixtures>({
  e2eMode: ['web', { option: true, scope: 'worker' }],

  e2eSkipReason: [
    async ({ e2eMode }, use) => {
      if (e2eMode === 'desktop') {
        const probe = probeElectronAvailability();
        if (!probe.available) {
          await use(probe.reason ?? 'Electron runtime is not available in this environment.');
          return;
        }
      }
      await use(null);
    },
    { scope: 'worker' },
  ],

  e2eRuntime: [
    async ({ e2eMode, e2eSkipReason }, use) => {
      if (e2eSkipReason) {
        await use(null);
        return;
      }

      const handle = e2eMode === 'desktop' ? await startElectronRuntime() : await startWebRuntime();
      try {
        await use(handle);
      } finally {
        await handle.close();
      }
    },
    { scope: 'worker' },
  ],

  runtime: async ({ e2eRuntime, e2eSkipReason }, use) => {
    base.skip(Boolean(e2eSkipReason), e2eSkipReason ?? 'E2E runtime unavailable.');
    if (!e2eRuntime) {
      throw new Error('E2E runtime handle was not initialized.');
    }
    await use(e2eRuntime);
  },

  appPage: async ({ runtime, browser }, use) => {
    if (runtime.mode === 'desktop' && runtime.electronApp) {
      const page = runtime.initialPage ?? (await runtime.electronApp.firstWindow());
      await page.setViewportSize({ width: 1440, height: 900 });
      await use(page);
      return;
    }

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    try {
      await page.goto(runtime.origin, { waitUntil: 'domcontentloaded' });
      await use(page);
    } finally {
      await context.close();
    }
  },
});

const workspaceFixtures = runtimeFixtures.extend<Omit<E2ETestFixtures, 'runtime' | 'appPage'>>({
  runtimeGuards: async ({ appPage }, use) => {
    const guards = attachRuntimeGuards(appPage);
    await use(guards);
    guards.assertClean('test-teardown');
    guards.dispose();
  },

  step: async ({ appPage, runtimeGuards }, use, testInfo) => {
    const runner = createStepRunner(appPage, testInfo, runtimeGuards);
    await use(runner);
  },

  captureThemes: async ({ appPage }, use, testInfo) => {
    await use(async (label: string, themes?: ThemeCaptureList) => {
      await captureThemesEvidence(appPage, testInfo, label, themes);
    });
  },

  seedProject: async ({ appPage }, use) => {
    const cleanups: Array<() => Promise<void>> = [];
    await use(async (options?: SeedProjectOptions) => {
      const seeded = await seedIsolatedProject(appPage, options);
      cleanups.push(() => seeded.cleanup());
      return {
        id: seeded.id,
        name: seeded.name,
        path: seeded.path,
        ...(seeded.sessionId ? { sessionId: seeded.sessionId } : {}),
      };
    });
    for (const cleanup of cleanups) {
      await cleanup();
    }
  },

  seedPlugin: async ({ appPage }, use) => {
    await use(async (pluginDirName: string) => seedLocalPlugin(appPage, pluginDirName));
  },

  stubDesktopBridge: async ({ appPage, runtime }, use) => {
    await use(async (spec: BridgeStubSpec) => {
      if (runtime.mode === 'desktop') {
        return;
      }
      await installDesktopBridgeStub(appPage, spec);
    });
  },

  hostShell: async ({ appPage, runtime }, use) => {
    await use(new HostShellSurface(appPage, runtime.origin));
  },

  projectMemory: async ({ appPage }, use) => {
    await use(new ProjectMemorySurface(appPage));
  },

  apiStudio: async ({ appPage }, use) => {
    await use(new ApiStudioSurface(appPage));
  },
});

export const test = mergeTests(workspaceFixtures);
export { expect };
