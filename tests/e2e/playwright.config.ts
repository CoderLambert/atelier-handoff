/**
 * @file Atelier 双模式（Web / Desktop / Component）Playwright 测试总配置。
 * @implementation 声明 web、desktop（限定 specs/desktop/**）与 component（frontend/src 下 .browser.test.ts/.tsx）三个项目，支持 ATELIER_E2E_WORKERS 并发覆盖、ATELIER_E2E_SUMMARY_FILE 独立摘要路径与 ATELIER_E2E_BLOB_REPORT_DIR/FILE 合并报告输出，统一启用 reducedMotion 减少浮层过渡抖动，并自动解析本机或沙盒 Chromium 路径。
 * @updated 2026-12-31T04:00:00+08:00
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type ReporterDescription } from '@playwright/test';
import type { E2EMode } from '#e2e/contracts/runtime.js';
import { resolveChromiumExecutable } from '#e2e/drivers/env.js';

const E2E_DIR = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = path.resolve(E2E_DIR, '..', '..');
const chromiumExecutable = resolveChromiumExecutable();

function resolvePlaywrightWorkers(): number {
  const raw = process.env.ATELIER_E2E_WORKERS?.trim();
  if (!raw) {
    return 1;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }
  return Math.min(parsed, 16);
}

const summaryOutputFile =
  process.env.ATELIER_E2E_SUMMARY_FILE?.trim() ||
  path.join(REPO_ROOT, 'test-results', 'e2e-summary.md');

const blobReportDir = process.env.ATELIER_E2E_BLOB_REPORT_DIR?.trim();
const blobReportFile = process.env.ATELIER_E2E_BLOB_REPORT_FILE?.trim();

const reporters: ReporterDescription[] = [
  ['list'],
  blobReportDir
    ? [
        'blob',
        {
          outputDir: path.isAbsolute(blobReportDir)
            ? blobReportDir
            : path.join(REPO_ROOT, blobReportDir),
          ...(blobReportFile ? { fileName: blobReportFile } : {}),
        },
      ]
    : [
        'html',
        {
          open: 'never',
          outputFolder: path.join(REPO_ROOT, 'playwright-report'),
        },
      ],
  [
    path.join(E2E_DIR, 'reporters', 'markdown-summary.ts'),
    {
      outputFile: summaryOutputFile,
    },
  ],
];

export default defineConfig<Record<string, never>, { e2eMode: E2EMode }>({
  testDir: path.join(E2E_DIR, 'specs'),
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: resolvePlaywrightWorkers(),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  outputDir: path.join(REPO_ROOT, 'test-results', 'playwright-artifacts'),
  globalSetup: path.join(E2E_DIR, 'global-setup.ts'),
  reporter: reporters,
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
      testMatch: 'desktop/**/*.e2e.ts',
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
