/**
 * @file 验证本地插件扫描目录持久化、多选批量预览授权与顺序容错安装以及远程请求作用域隔离。
 * @implementation 覆盖 local-plugin-batch 纯逻辑单测，以及在隔离 Chromium 中验证 localStorage 自动回填重扫、全选/单条预览/批量授权顺序安装（单项失败不中断）及挂起远程预览不阻塞本地扫描。
 * @updated 2026-12-18T18:08:00+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import type { ExternalPluginPreviewResponse, ScannedLocalPlugin } from '@shared/plugins';
import {
  buildInstallRequestFromPreview,
  classifyScannedPluginStatus,
  LAST_LOCAL_SCAN_DIR_STORAGE_KEY,
  readLastLocalScanDir,
  summarizeBatchPreview,
  writeLastLocalScanDir,
  type BatchPluginEntry,
} from './local-plugin-batch';

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((path) => path && existsSync(path));

function makeScannedPlugin(overrides: Partial<ScannedLocalPlugin> = {}): ScannedLocalPlugin {
  return {
    id: 'community.demo',
    name: 'Demo Plugin',
    description: 'Demo description',
    version: '1.0.0',
    trustLevel: 'sandboxed',
    path: '/plugins/demo',
    source: 'local:/plugins/demo',
    permissions: ['storage'],
    ...overrides,
  };
}

function makePreview(
  plugin: ScannedLocalPlugin,
  overrides: Partial<ExternalPluginPreviewResponse> = {},
): ExternalPluginPreviewResponse {
  return {
    manifest: {
      id: plugin.id,
      name: plugin.name,
      description: plugin.description,
      version: plugin.version,
      apiVersion: 1,
      trustLevel: plugin.trustLevel,
      icon: 'box',
      defaultEnabled: true,
      uiEntry: 'index.html',
      permissions: plugin.permissions,
      contributes: {},
    },
    source: {
      kind: 'local',
      path: plugin.path,
    },
    files: ['atelier-plugin.json', 'index.js'],
    totalBytes: 2048,
    packageDigest: `sha256:${plugin.id.replace(/[^a-z0-9]/g, '')}0000000000000000`,
    trustLevel: plugin.trustLevel,
    trustEscalation: false,
    requiresTrustedHostApproval: plugin.trustLevel === 'trusted-host',
    existingVersion: plugin.installedVersion,
    addedPermissions: [],
    ...overrides,
  };
}

test('local scan directory storage helpers trim, persist, and tolerate storage errors', () => {
  const map = new Map<string, string>();
  const memoryStorage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };

  assert.equal(readLastLocalScanDir(memoryStorage), undefined);
  writeLastLocalScanDir('   ', memoryStorage);
  assert.equal(readLastLocalScanDir(memoryStorage), undefined);

  writeLastLocalScanDir('  F:\\工作\\atelier-handoff\\examples\\plugins  ', memoryStorage);
  assert.equal(
    map.get(LAST_LOCAL_SCAN_DIR_STORAGE_KEY),
    'F:\\工作\\atelier-handoff\\examples\\plugins',
  );
  assert.equal(readLastLocalScanDir(memoryStorage), 'F:\\工作\\atelier-handoff\\examples\\plugins');

  const brokenStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(readLastLocalScanDir(brokenStorage), undefined);
  assert.doesNotThrow(() => writeLastLocalScanDir('/tmp/plugins', brokenStorage));
});

test('classifyScannedPluginStatus distinguishes not-installed, installed, and updatable', () => {
  assert.equal(classifyScannedPluginStatus({ version: '1.0.0' }), 'not-installed');
  assert.equal(
    classifyScannedPluginStatus({ version: '1.0.0', installedVersion: '1.0.0' }),
    'installed',
  );
  assert.equal(
    classifyScannedPluginStatus({ version: '2.1.0', installedVersion: '2.0.0' }),
    'updatable',
  );
});

test('summarizeBatchPreview aggregates permissions, Tier 2 trust, policy blocks, and devReload', () => {
  const tier1 = makeScannedPlugin({
    id: 'community.kanban',
    name: 'Todo Kanban',
    permissions: ['storage', 'mcp-tools'],
  });
  const tier2New = makeScannedPlugin({
    id: 'community.explorer',
    name: 'Code Explorer',
    trustLevel: 'trusted-host',
    permissions: ['storage', 'workspace-fs:read'],
    version: '2.0.0',
    installedVersion: '1.0.0',
  });
  const tier2Dev = makeScannedPlugin({
    id: 'community.runner',
    name: 'Task Runner',
    trustLevel: 'trusted-host',
    permissions: ['terminal'],
    version: '2.1.0',
    installedVersion: '2.1.0',
  });
  const broken = makeScannedPlugin({ id: 'community.broken', name: 'Broken' });

  const tier2NewPreview = makePreview(tier2New, {
    addedPermissions: ['workspace-fs:read'],
    requiresTrustedHostApproval: true,
  });
  const tier2DevPreview = makePreview(tier2Dev, {
    requiresTrustedHostApproval: false,
    trustEscalation: false,
  });

  const entries: BatchPluginEntry[] = [
    { plugin: tier1, status: 'ready', preview: makePreview(tier1) },
    { plugin: tier2New, status: 'ready', preview: tier2NewPreview },
    { plugin: tier2Dev, status: 'ready', preview: tier2DevPreview },
    { plugin: broken, status: 'preview-failed', error: 'Invalid manifest' },
  ];

  const blocked = summarizeBatchPreview(entries, false);
  assert.equal(blocked.readyEntries.length, 3);
  assert.equal(blocked.previewFailedEntries.length, 1);
  assert.equal(blocked.policyBlockedEntries.length, 2);
  assert.equal(blocked.canStartInstall, false);

  const allowed = summarizeBatchPreview(entries, true);
  assert.equal(allowed.policyBlockedEntries.length, 0);
  assert.equal(allowed.trustedHostNeedsConfirmEntries.length, 1);
  assert.equal(allowed.trustedHostNeedsConfirmEntries[0]?.plugin.id, 'community.explorer');
  assert.equal(allowed.trustedHostDevReloadEntries.length, 1);
  assert.equal(allowed.trustedHostDevReloadEntries[0]?.plugin.id, 'community.runner');
  assert.equal(allowed.canStartInstall, true);

  const storagePerm = allowed.aggregatedPermissions.find((p) => p.permission === 'storage');
  assert.deepEqual(storagePerm, { permission: 'storage', count: 2, isAddedInAny: false });
  const fsPerm = allowed.aggregatedPermissions.find((p) => p.permission === 'workspace-fs:read');
  assert.deepEqual(fsPerm, { permission: 'workspace-fs:read', count: 1, isAddedInAny: true });

  const reqNew = buildInstallRequestFromPreview(tier2New.source, tier2NewPreview);
  assert.equal(reqNew.confirmTrustedHost, true);
  assert.equal(reqNew.devReload, undefined);

  const reqDev = buildInstallRequestFromPreview(tier2Dev.source, tier2DevPreview);
  assert.equal(reqDev.confirmTrustedHost, undefined);
  assert.equal(reqDev.devReload, true);
});

test(
  'ExternalPluginInstallDialog persists local scan dir, supports multi-select batch install with fault isolation, and never lets remote preview block local scan',
  { skip: !browserPath, timeout: 30_000 },
  async () => {
    const root = fileURLToPath(new URL('../../../../../', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
          import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
          import { ExternalPluginInstallDialog } from '@features/inspector/settings/plugins/external-plugin-manager';
          import { initializeUiLanguage } from '@/i18n';

          const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

          function Harness() {
            const [open, setOpen] = useState(false);
            const [initialSource, setInitialSource] = useState('');
            const [autoPreview, setAutoPreview] = useState(false);

            return (
              <div>
                <button
                  type="button"
                  data-open-normal="true"
                  onClick={() => {
                    setInitialSource('');
                    setAutoPreview(false);
                    setOpen(true);
                  }}
                >
                  Open Normal
                </button>
                <button
                  type="button"
                  data-open-slow-remote="true"
                  onClick={() => {
                    setInitialSource('https://github.com/org/slow-remote-plugin');
                    setAutoPreview(true);
                    setOpen(true);
                  }}
                >
                  Open Slow Remote
                </button>
                <ExternalPluginInstallDialog
                  open={open}
                  allowTrustedHostPlugins={true}
                  initialSource={initialSource}
                  autoPreview={autoPreview}
                  onOpenChange={setOpen}
                />
              </div>
            );
          }

          await initializeUiLanguage();
          createRoot(document.getElementById('app')).render(
            <QueryClientProvider client={client}>
              <Harness />
            </QueryClientProvider>
          );
        `,
      },
      tsconfig: `${root}/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });

    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);

    const scanDir = 'F:\\工作\\atelier-handoff\\examples\\plugins';
    const scannedPlugins: ScannedLocalPlugin[] = [
      makeScannedPlugin({
        id: 'community.alpha',
        name: 'Alpha Kanban',
        version: '1.0.0',
        trustLevel: 'sandboxed',
        path: `${scanDir}\\alpha`,
        source: `local:${scanDir}\\alpha`,
        permissions: ['storage'],
      }),
      makeScannedPlugin({
        id: 'community.beta',
        name: 'Beta IDE',
        version: '2.1.0',
        installedVersion: '2.0.0',
        trustLevel: 'trusted-host',
        path: `${scanDir}\\beta`,
        source: `local:${scanDir}\\beta`,
        permissions: ['storage', 'terminal'],
      }),
      makeScannedPlugin({
        id: 'community.gamma',
        name: 'Gamma Guard',
        version: '1.2.0',
        installedVersion: '1.2.0',
        trustLevel: 'sandboxed',
        path: `${scanDir}\\gamma`,
        source: `local:${scanDir}\\gamma`,
        permissions: ['mcp-tools'],
      }),
    ];

    const remotePreviewRequests: string[] = [];
    const scanRequests: string[] = [];
    const installRequests: string[] = [];
    let releaseSlowRemote: (() => void) | undefined;

    const browser = await chromium.launch({ executablePath: browserPath, headless: true });

    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.setDefaultTimeout(5_000);
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.stack ?? err.message));

      await page.route('http://atelier.test/**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());

        if (url.pathname === '/') {
          await route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: '<!doctype html><div id="app"></div><script type="module" src="/bundle.js"></script>',
          });
          return;
        }
        if (url.pathname === '/bundle.js') {
          await route.fulfill({
            status: 200,
            contentType: 'application/javascript; charset=utf-8',
            body: bundle,
          });
          return;
        }
        if (url.pathname === '/api/bootstrap') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              csrfToken: 'test-csrf',
              cursor: 1,
              projects: [],
              sessions: [],
              runs: [],
              artifacts: [],
              config: {
                gateway: 'http://atelier.test:3001',
                managedGateway: false,
                model: 'claude-sonnet',
                maxTurns: 20,
                timeoutMs: 60_000,
              },
              capabilities: { commands: true, nativeExecution: true, sideChat: true },
              connection: { available: true, message: 'ok' },
            }),
          });
          return;
        }
        if (url.pathname === '/api/projects/pick-directory' && req.method() === 'POST') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ path: scanDir }),
          });
          return;
        }
        if (url.pathname === '/api/plugins/external/scan-local' && req.method() === 'POST') {
          const parsed = req.postDataJSON() as { path: string };
          scanRequests.push(parsed.path);
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              rootPath: scanDir,
              plugins: scannedPlugins,
              skippedInvalid: 0,
            }),
          });
          return;
        }
        if (url.pathname === '/api/plugins/external/preview' && req.method() === 'POST') {
          const parsed = req.postDataJSON() as { source: string };
          if (parsed.source.startsWith('https://')) {
            remotePreviewRequests.push(parsed.source);
            await new Promise<void>((resolve) => {
              releaseSlowRemote = resolve;
            });
            await route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: JSON.stringify({
                error: { code: 'REMOTE_TIMEOUT', message: 'Late remote timeout error' },
              }),
            });
            return;
          }
          const matched = scannedPlugins.find((p) => p.source === parsed.source);
          if (!matched) {
            await route.fulfill({
              status: 404,
              contentType: 'application/json',
              body: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Plugin not found' } }),
            });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(makePreview(matched)),
          });
          return;
        }
        if (url.pathname === '/api/plugins/external/install' && req.method() === 'POST') {
          const parsed = req.postDataJSON() as { source: string };
          installRequests.push(parsed.source);
          const matched = scannedPlugins.find((p) => p.source === parsed.source);
          if (matched?.id === 'community.alpha') {
            await route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: JSON.stringify({
                error: { code: 'INSTALL_FAILED', message: 'Simulated disk write failure' },
              }),
            });
            return;
          }
          assert.ok(matched);
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              installed: {
                id: matched.id,
                manifest: {
                  id: matched.id,
                  name: matched.name,
                  description: matched.description,
                  version: matched.version,
                  apiVersion: 1,
                  trustLevel: matched.trustLevel,
                  icon: 'box',
                  defaultEnabled: true,
                  uiEntry: 'index.html',
                  permissions: matched.permissions,
                  contributes: {},
                },
                source: { kind: 'local', path: matched.path },
                grantedPermissions: matched.permissions,
                trustLevel: matched.trustLevel,
                installedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                packageDigest: 'sha256:0000000000000000',
              },
              upgraded: Boolean(matched.installedVersion),
            }),
          });
          return;
        }
        await route.abort();
      });

      await page.goto('http://atelier.test/');

      // 1. Open dialog normally: zero remote preview requests should be triggered
      await page.locator('[data-open-normal="true"]').click();
      await page.locator('[role="dialog"]').waitFor();
      assert.equal(remotePreviewRequests.length, 0);

      // Switch to Local tab & pick directory -> persists to localStorage
      await page.locator('[data-plugin-source-tab="local"]').click();
      await page.locator('[data-local-scan-choose="true"]').click();
      await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
      assert.equal(
        await page.evaluate((k) => window.localStorage.getItem(k), LAST_LOCAL_SCAN_DIR_STORAGE_KEY),
        scanDir,
      );
      assert.equal(await page.locator('[data-local-plugin-updatable="community.beta"]').count(), 1);
      assert.equal(
        await page.locator('[data-local-plugin-updatable="community.gamma"]').count(),
        0,
      );

      // 2. Close dialog, reopen, switch to Local tab -> auto-fills & auto-rescans persisted dir
      await page.keyboard.press('Escape');
      await page.locator('[role="dialog"]').waitFor({ state: 'hidden' });
      const scansBeforeReopen = scanRequests.length;

      await page.locator('[data-open-normal="true"]').click();
      await page.locator('[role="dialog"]').waitFor();
      await page.locator('[data-plugin-source-tab="local"]').click();
      await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
      assert.equal(scanRequests.length, scansBeforeReopen + 1);
      assert.equal(await page.locator('[data-local-scan-root-path="true"]').textContent(), scanDir);
      assert.equal(await page.locator('[data-local-scan-refresh="true"]').count(), 1);
      assert.equal(await page.locator('[data-local-scan-choose="true"]').count(), 1);

      // Click Refresh -> triggers another scan of the same path
      await page.locator('[data-local-scan-refresh="true"]').click();
      await page.waitForFunction(
        () => document.querySelectorAll('[data-local-plugin-row]').length === 3,
      );
      assert.equal(scanRequests.length, scansBeforeReopen + 2);

      // 3. Select All / Deselect All + Single Preview + Batch Preview & Sequential Install
      await page.locator('[data-local-select-all="true"]').click();
      assert.match(
        (await page.locator('[data-local-selected-count="true"]').textContent()) ?? '',
        /3 \/ 3/,
      );
      await page.locator('[data-local-select-all="true"]').click();
      assert.match(
        (await page.locator('[data-local-selected-count="true"]').textContent()) ?? '',
        /0 \/ 3/,
      );

      // Single-item preview still works
      await page.locator('[data-local-plugin-preview="community.gamma"]').click();
      await page.locator('[data-single-plugin-preview="true"]').waitFor();

      // Multi-select Alpha (Tier 1, fails) & Beta (Tier 2, succeeds) -> Batch preview
      await page.locator('[data-local-plugin-checkbox="community.alpha"]').click();
      await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
      await page.locator('[data-local-batch-preview="true"]').click();
      await page.locator('[data-batch-plugin-panel="true"][data-batch-phase="ready"]').waitFor();

      // Tier 2 risk confirmation is required before batch install button enables
      const batchConfirmBtn = page.locator('[data-batch-confirm-install="true"]');
      assert.equal(await batchConfirmBtn.isDisabled(), true);
      await page.locator('[data-trusted-host-risk-box="true"] [role="switch"]').click();
      assert.equal(await batchConfirmBtn.isDisabled(), false);

      // Execute sequential batch install: Alpha fails, Beta succeeds without aborting batch
      await batchConfirmBtn.click();
      await page.locator('[data-batch-plugin-panel="true"][data-batch-phase="done"]').waitFor();
      assert.equal(
        await page
          .locator('[data-batch-item="community.alpha"]')
          .getAttribute('data-batch-item-status'),
        'failed',
      );
      assert.equal(
        await page
          .locator('[data-batch-item="community.beta"]')
          .getAttribute('data-batch-item-status'),
        'succeeded',
      );
      assert.equal(installRequests.length, 2);

      await page.locator('[data-batch-done-close="true"]').click();
      await page.locator('[role="dialog"]').waitFor({ state: 'hidden' });

      // 4. Slow/hanging remote GitHub preview must NOT block switching to Local tab & scanning
      await page.locator('[data-open-slow-remote="true"]').click();
      await page.locator('[role="dialog"]').waitFor();
      const localTabBtn = page.locator('[data-plugin-source-tab="local"]');
      assert.equal(await localTabBtn.isDisabled(), false);

      await localTabBtn.click();
      await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
      assert.equal(remotePreviewRequests.length, 1);

      // Even if the stale remote request resolves late with a 500 error, it must be discarded
      releaseSlowRemote?.();
      await page.waitForTimeout(100);
      assert.equal(await page.locator('[role="alert"]').count(), 0);

      if (pageErrors.length > 0) throw new Error(pageErrors.join('\n'));
    } finally {
      releaseSlowRemote?.();
      await browser.close();
    }
  },
);

test(
  'ExternalPluginInstallDialog handles first-run picker error, stale persisted path recovery, selection change during batch preview, and Tier 2 policy blocking',
  { skip: !browserPath, timeout: 30_000 },
  async () => {
    const root = fileURLToPath(new URL('../../../../../', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
          import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
          import { ExternalPluginInstallDialog } from '@features/inspector/settings/plugins/external-plugin-manager';
          import { initializeUiLanguage } from '@/i18n';

          const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

          function Harness() {
            const [open, setOpen] = useState(false);
            const [allowTrusted, setAllowTrusted] = useState(false);

            return (
              <div>
                <button
                  type="button"
                  data-open-policy-blocked="true"
                  onClick={() => {
                    setAllowTrusted(false);
                    setOpen(true);
                  }}
                >
                  Open Policy Blocked
                </button>
                <button
                  type="button"
                  data-open-policy-allowed="true"
                  onClick={() => {
                    setAllowTrusted(true);
                    setOpen(true);
                  }}
                >
                  Open Policy Allowed
                </button>
                <ExternalPluginInstallDialog
                  open={open}
                  allowTrustedHostPlugins={allowTrusted}
                  onOpenChange={setOpen}
                />
              </div>
            );
          }

          await initializeUiLanguage();
          createRoot(document.getElementById('app')).render(
            <QueryClientProvider client={client}>
              <Harness />
            </QueryClientProvider>
          );
        `,
      },
      tsconfig: `${root}/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });

    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);

    const validDir = 'F:\\工作\\atelier-handoff\\examples\\plugins';
    const missingDir = 'F:\\工作\\deleted-plugins-folder';
    const scannedPlugins: ScannedLocalPlugin[] = [
      makeScannedPlugin({
        id: 'community.alpha',
        name: 'Alpha Kanban',
        version: '1.0.0',
        trustLevel: 'sandboxed',
        path: `${validDir}\\alpha`,
        source: `local:${validDir}\\alpha`,
        permissions: ['storage'],
      }),
      makeScannedPlugin({
        id: 'community.beta',
        name: 'Beta IDE',
        version: '2.1.0',
        trustLevel: 'trusted-host',
        path: `${validDir}\\beta`,
        source: `local:${validDir}\\beta`,
        permissions: ['terminal'],
      }),
    ];

    let failPickerOnce = true;
    let holdLocalPreview = false;
    let releaseLocalPreview: (() => void) | undefined;

    const browser = await chromium.launch({ executablePath: browserPath, headless: true });

    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.setDefaultTimeout(5_000);
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.stack ?? err.message));

      await page.route('http://atelier.test/**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());

        if (url.pathname === '/') {
          await route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: '<!doctype html><div id="app"></div><script type="module" src="/bundle.js"></script>',
          });
          return;
        }
        if (url.pathname === '/bundle.js') {
          await route.fulfill({
            status: 200,
            contentType: 'application/javascript; charset=utf-8',
            body: bundle,
          });
          return;
        }
        if (url.pathname === '/api/bootstrap') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              csrfToken: 'test-csrf',
              cursor: 1,
              projects: [],
              sessions: [],
              runs: [],
              artifacts: [],
              config: {
                gateway: 'http://atelier.test:3001',
                managedGateway: false,
                model: 'claude-sonnet',
                maxTurns: 20,
                timeoutMs: 60_000,
              },
              capabilities: { commands: true, nativeExecution: true, sideChat: true },
              connection: { available: true, message: 'ok' },
            }),
          });
          return;
        }
        if (url.pathname === '/api/projects/pick-directory' && req.method() === 'POST') {
          if (failPickerOnce) {
            failPickerOnce = false;
            await route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: JSON.stringify({
                error: { code: 'PICK_FAILED', message: 'Native directory picker failed' },
              }),
            });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ path: validDir }),
          });
          return;
        }
        if (url.pathname === '/api/plugins/external/scan-local' && req.method() === 'POST') {
          const parsed = req.postDataJSON() as { path: string };
          if (parsed.path === missingDir) {
            await route.fulfill({
              status: 404,
              contentType: 'application/json',
              body: JSON.stringify({
                error: { code: 'DIR_NOT_FOUND', message: 'Saved directory no longer exists' },
              }),
            });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              rootPath: validDir,
              plugins: scannedPlugins,
              skippedInvalid: 0,
            }),
          });
          return;
        }
        if (url.pathname === '/api/plugins/external/preview' && req.method() === 'POST') {
          const parsed = req.postDataJSON() as { source: string };
          if (holdLocalPreview) {
            await new Promise<void>((resolve) => {
              releaseLocalPreview = resolve;
            });
          }
          const matched = scannedPlugins.find((p) => p.source === parsed.source);
          assert.ok(matched);
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(makePreview(matched)),
          });
          return;
        }
        await route.abort();
      });

      await page.goto('http://atelier.test/');

      // (a) First-run pick-directory error must be visible (not hidden in empty branch)
      await page.locator('[data-open-policy-blocked="true"]').click();
      await page.locator('[role="dialog"]').waitFor();
      await page.locator('[data-plugin-source-tab="local"]').click();
      await page.locator('[data-local-scan-choose="true"]').click();
      await page.locator('[data-local-scan-error="true"]').waitFor();
      assert.match(
        (await page.locator('[data-local-scan-error="true"]').textContent()) ?? '',
        /Native directory picker failed/,
      );
      await page.keyboard.press('Escape');
      await page.locator('[role="dialog"]').waitFor({ state: 'hidden' });

      // (b) Stale persisted path returns 404 -> shows error, preserves Refresh & Choose folder recovery
      await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [
        LAST_LOCAL_SCAN_DIR_STORAGE_KEY,
        missingDir,
      ] as const);
      await page.locator('[data-open-policy-blocked="true"]').click();
      await page.locator('[role="dialog"]').waitFor();
      await page.locator('[data-plugin-source-tab="local"]').click();
      await page.locator('[data-local-scan-error="true"]').waitFor();
      assert.equal(
        await page.locator('[data-local-scan-root-path="true"]').textContent(),
        missingDir,
      );
      assert.equal(await page.locator('[data-local-scan-refresh="true"]').count(), 1);
      // Recover by choosing a valid folder
      await page.locator('[data-local-scan-choose="true"]').click();
      await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
      assert.equal(await page.locator('[data-local-scan-error="true"]').count(), 0);

      // (c) Toggling a checkbox while batch preview is in flight cancels and resets batch panel
      holdLocalPreview = true;
      await page.locator('[data-local-plugin-checkbox="community.alpha"]').click();
      await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
      await page.locator('[data-local-batch-preview="true"]').click();
      await page
        .locator('[data-batch-plugin-panel="true"][data-batch-phase="previewing"]')
        .waitFor();
      await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
      assert.equal(await page.locator('[data-batch-plugin-panel="true"]').count(), 0);
      holdLocalPreview = false;
      releaseLocalPreview?.();
      await page.waitForTimeout(80);
      assert.equal(await page.locator('[data-batch-plugin-panel="true"]').count(), 0);

      // (d) Tier 2 policy disabled blocks batch install confirm button
      await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
      await page.locator('[data-local-batch-preview="true"]').click();
      await page.locator('[data-batch-plugin-panel="true"][data-batch-phase="ready"]').waitFor();
      assert.equal(await page.locator('[data-batch-confirm-install="true"]').isDisabled(), true);
      assert.equal(
        await page.locator('[data-batch-plugin-panel="true"] [role="alert"]').count(),
        1,
      );

      if (pageErrors.length > 0) throw new Error(pageErrors.join('\n'));
    } finally {
      releaseLocalPreview?.();
      await browser.close();
    }
  },
);
