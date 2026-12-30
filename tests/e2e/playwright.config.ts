/**
 * @file Atelier 双模式（Web / Desktop / Component）Playwright 测试总配置。
 * @implementation 声明 web、desktop 与 component（frontend/src 下 .browser.test.ts/.tsx）三个项目，统一启用 reducedMotion 减少浮层过渡抖动，接入官方 HTML 与自定义 Markdown 摘要双报告器，并自动解析本机或沙盒 Chromium 路径。
 * @updated 2026-12-30T23:59:00+08:00
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import type { E2EMode } from '#e2e/contracts/runtime.js';
import { resolveChromiumExecutable } from '#e2e/drivers/env.js';

const E2E_DIR = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = path.resolve(E2E_DIR, '..', '..');
const chromiumExecutable = resolveChromiumExecutable();

export default defineConfig<Record<string, never>, { e2eMode: E2EMode }>({
  testDir: path.join(E2E_DIR, 'specs'),
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  outputDir: path.join(REPO_ROOT, 'test-results', 'playwright-artifacts'),
  globalSetup: path.join(E2E_DIR, 'global-setup.ts'),
  reporter: [
    ['list'],
    [
      'html',
      {
        open: 'never',
        outputFolder: path.join(REPO_ROOT, 'playwright-report'),
      },
    ],
    [
      path.join(E2E_DIR, 'reporters', 'markdown-summary.ts'),
      {
        outputFile: path.join(REPO_ROOT, 'test-results', 'e2e-summary.md'),
      },
    ],
  ],
  use: {
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions: {
      ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    },
  },
  projects: [
    {
      name: 'web',
      grepInvert: /@desktop-only/,
      use: {
        e2eMode: 'web',
      },
    },
    {
      name: 'desktop',
      use: {
        e2eMode: 'desktop',
      },
    },
    {
      name: 'component',
      testDir: path.join(REPO_ROOT, 'frontend', 'src'),
      testMatch: '**/*.browser.test.{ts,tsx}',
      grepInvert: /@desktop-only/,
      use: {
        e2eMode: 'web',
      },
    },
  ],
});
