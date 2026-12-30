/**
 * @file 验证本地插件扫描目录持久化、多选批量预览授权与顺序容错安装以及远程请求作用域隔离的浏览器交互。
 * @implementation 通过 Playwright component project 与回环服务验证 localStorage 自动回填重扫、全选/单条预览/批量授权顺序安装（单项失败不中断）及挂起远程预览不阻塞本地扫描。
 * @updated 2026-12-30T23:59:00+08:00
 */
import type { ExternalPluginPreviewResponse, ScannedLocalPlugin } from '@shared/plugins';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';
import { LAST_LOCAL_SCAN_DIR_STORAGE_KEY } from '../local-plugin-batch';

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

const ENTRY_BATCH_FLOW = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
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
      <TooltipProvider>
        <Harness />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

const ENTRY_POLICY_FLOW = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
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
      <TooltipProvider>
        <Harness />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('ExternalPluginInstallDialog persists local scan dir, supports multi-select batch install with fault isolation, and never lets remote preview block local scan', async ({
  page,
}) => {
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

  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    entryCode: ENTRY_BATCH_FLOW,
    onRequest: async (req, res, url) => {
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, {
          csrfToken: 'test-csrf',
          cursor: 1,
          projects: [],
          sessions: [],
          runs: [],
          artifacts: [],
          config: {
            gateway: 'http://127.0.0.1:3001',
            managedGateway: false,
            model: 'claude-sonnet',
            maxTurns: 20,
            timeoutMs: 60_000,
          },
          capabilities: { commands: true, nativeExecution: true, sideChat: true },
          connection: { available: true, message: 'ok' },
        });
        return;
      }
      if (url.pathname === '/api/projects/pick-directory' && req.method === 'POST') {
        sendJsonResponse(res, 200, { path: scanDir });
        return;
      }
      if (url.pathname === '/api/plugins/external/scan-local' && req.method === 'POST') {
        const parsed = (await readJsonBody(req)) as { path: string };
        scanRequests.push(parsed.path);
        sendJsonResponse(res, 200, {
          rootPath: scanDir,
          plugins: scannedPlugins,
          skippedInvalid: 0,
        });
        return;
      }
      if (url.pathname === '/api/plugins/external/preview' && req.method === 'POST') {
        const parsed = (await readJsonBody(req)) as { source: string };
        if (parsed.source.startsWith('https://')) {
          remotePreviewRequests.push(parsed.source);
          await new Promise<void>((resolve) => {
            releaseSlowRemote = resolve;
          });
          sendJsonResponse(res, 500, {
            error: { code: 'REMOTE_TIMEOUT', message: 'Late remote timeout error' },
          });
          return;
        }
        const matched = scannedPlugins.find((p) => p.source === parsed.source);
        if (!matched) {
          sendJsonResponse(res, 404, { error: { code: 'NOT_FOUND', message: 'Plugin not found' } });
          return;
        }
        sendJsonResponse(res, 200, makePreview(matched));
        return;
      }
      if (url.pathname === '/api/plugins/external/install' && req.method === 'POST') {
        const parsed = (await readJsonBody(req)) as { source: string };
        installRequests.push(parsed.source);
        const matched = scannedPlugins.find((p) => p.source === parsed.source);
        if (matched?.id === 'community.alpha') {
          sendJsonResponse(res, 500, {
            error: { code: 'INSTALL_FAILED', message: 'Simulated disk write failure' },
          });
          return;
        }
        if (!matched) {
          sendJsonResponse(res, 404, { error: { code: 'NOT_FOUND', message: 'Plugin not found' } });
          return;
        }
        sendJsonResponse(res, 200, {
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
        });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
    onBeforeClose: () => {
      releaseSlowRemote?.();
    },
  });

  try {
    await page.locator('[data-open-normal="true"]').click();
    await page.locator('[role="dialog"]').waitFor();
    expect(remotePreviewRequests.length).toBe(0);

    await page.locator('[data-plugin-source-tab="local"]').click();
    await page.locator('[data-local-scan-choose="true"]').click();
    await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
    expect(
      await page.evaluate((k) => window.localStorage.getItem(k), LAST_LOCAL_SCAN_DIR_STORAGE_KEY),
    ).toBe(scanDir);
    expect(await page.locator('[data-local-plugin-updatable="community.beta"]').count()).toBe(1);
    expect(await page.locator('[data-local-plugin-updatable="community.gamma"]').count()).toBe(0);

    await page.keyboard.press('Escape');
    await page.locator('[role="dialog"]').waitFor({ state: 'hidden' });
    const scansBeforeReopen = scanRequests.length;

    await page.locator('[data-open-normal="true"]').click();
    await page.locator('[role="dialog"]').waitFor();
    await page.locator('[data-plugin-source-tab="local"]').click();
    await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
    expect(scanRequests.length).toBe(scansBeforeReopen + 1);
    expect(await page.locator('[data-local-scan-root-path="true"]').textContent()).toBe(scanDir);
    expect(await page.locator('[data-local-scan-refresh="true"]').count()).toBe(1);
    expect(await page.locator('[data-local-scan-choose="true"]').count()).toBe(1);

    await page.locator('[data-local-scan-refresh="true"]').click();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-local-plugin-row]').length === 3,
    );
    expect(scanRequests.length).toBe(scansBeforeReopen + 2);

    await page.locator('[data-local-select-all="true"]').click();
    expect((await page.locator('[data-local-selected-count="true"]').textContent()) ?? '').toMatch(
      /3 \/ 3/,
    );
    await page.locator('[data-local-select-all="true"]').click();
    expect((await page.locator('[data-local-selected-count="true"]').textContent()) ?? '').toMatch(
      /0 \/ 3/,
    );

    await page.locator('[data-local-plugin-preview="community.gamma"]').click();
    await page.locator('[data-single-plugin-preview="true"]').waitFor();

    await page.locator('[data-local-plugin-checkbox="community.alpha"]').click();
    await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
    await page.locator('[data-local-batch-preview="true"]').click();
    await page.locator('[data-batch-plugin-panel="true"][data-batch-phase="ready"]').waitFor();

    const batchConfirmBtn = page.locator('[data-batch-confirm-install="true"]');
    expect(await batchConfirmBtn.isDisabled()).toBe(true);
    await page.locator('[data-trusted-host-risk-box="true"] [role="switch"]').click();
    expect(await batchConfirmBtn.isDisabled()).toBe(false);

    await batchConfirmBtn.click();
    await page.locator('[data-batch-plugin-panel="true"][data-batch-phase="done"]').waitFor();
    expect(
      await page
        .locator('[data-batch-item="community.alpha"]')
        .getAttribute('data-batch-item-status'),
    ).toBe('failed');
    expect(
      await page
        .locator('[data-batch-item="community.beta"]')
        .getAttribute('data-batch-item-status'),
    ).toBe('succeeded');
    expect(installRequests.length).toBe(2);

    await page.locator('[data-batch-done-close="true"]').click();
    await page.locator('[role="dialog"]').waitFor({ state: 'hidden' });

    await page.locator('[data-open-slow-remote="true"]').click();
    await page.locator('[role="dialog"]').waitFor();
    const localTabBtn = page.locator('[data-plugin-source-tab="local"]');
    expect(await localTabBtn.isDisabled()).toBe(false);

    await localTabBtn.click();
    await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
    expect(remotePreviewRequests.length).toBe(1);

    releaseSlowRemote?.();
    await page.waitForTimeout(100);
    expect(await page.locator('[role="alert"]').count()).toBe(0);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('ExternalPluginInstallDialog handles first-run picker error, stale persisted path recovery, selection change during batch preview, and Tier 2 policy blocking', async ({
  page,
}) => {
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

  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    entryCode: ENTRY_POLICY_FLOW,
    onRequest: async (req, res, url) => {
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, {
          csrfToken: 'test-csrf',
          cursor: 1,
          projects: [],
          sessions: [],
          runs: [],
          artifacts: [],
          config: {
            gateway: 'http://127.0.0.1:3001',
            managedGateway: false,
            model: 'claude-sonnet',
            maxTurns: 20,
            timeoutMs: 60_000,
          },
          capabilities: { commands: true, nativeExecution: true, sideChat: true },
          connection: { available: true, message: 'ok' },
        });
        return;
      }
      if (url.pathname === '/api/projects/pick-directory' && req.method === 'POST') {
        if (failPickerOnce) {
          failPickerOnce = false;
          sendJsonResponse(res, 500, {
            error: { code: 'PICK_FAILED', message: 'Native directory picker failed' },
          });
          return;
        }
        sendJsonResponse(res, 200, { path: validDir });
        return;
      }
      if (url.pathname === '/api/plugins/external/scan-local' && req.method === 'POST') {
        const parsed = (await readJsonBody(req)) as { path: string };
        if (parsed.path === missingDir) {
          sendJsonResponse(res, 404, {
            error: { code: 'DIR_NOT_FOUND', message: 'Saved directory no longer exists' },
          });
          return;
        }
        sendJsonResponse(res, 200, {
          rootPath: validDir,
          plugins: scannedPlugins,
          skippedInvalid: 0,
        });
        return;
      }
      if (url.pathname === '/api/plugins/external/preview' && req.method === 'POST') {
        const parsed = (await readJsonBody(req)) as { source: string };
        if (holdLocalPreview) {
          await new Promise<void>((resolve) => {
            releaseLocalPreview = resolve;
          });
        }
        const matched = scannedPlugins.find((p) => p.source === parsed.source);
        if (!matched) {
          sendJsonResponse(res, 404, { error: { code: 'NOT_FOUND', message: 'Plugin not found' } });
          return;
        }
        sendJsonResponse(res, 200, makePreview(matched));
        return;
      }
      sendJsonResponse(res, 404, {});
    },
    onBeforeClose: () => {
      releaseLocalPreview?.();
    },
  });

  try {
    await page.locator('[data-open-policy-blocked="true"]').click();
    await page.locator('[role="dialog"]').waitFor();
    await page.locator('[data-plugin-source-tab="local"]').click();
    await page.locator('[data-local-scan-choose="true"]').click();
    await page.locator('[data-local-scan-error="true"]').waitFor();
    expect((await page.locator('[data-local-scan-error="true"]').textContent()) ?? '').toMatch(
      /Native directory picker failed/,
    );
    await page.keyboard.press('Escape');
    await page.locator('[role="dialog"]').waitFor({ state: 'hidden' });

    await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [
      LAST_LOCAL_SCAN_DIR_STORAGE_KEY,
      missingDir,
    ] as const);
    await page.locator('[data-open-policy-blocked="true"]').click();
    await page.locator('[role="dialog"]').waitFor();
    await page.locator('[data-plugin-source-tab="local"]').click();
    await page.locator('[data-local-scan-error="true"]').waitFor();
    expect(await page.locator('[data-local-scan-root-path="true"]').textContent()).toBe(missingDir);
    expect(await page.locator('[data-local-scan-refresh="true"]').count()).toBe(1);

    await page.locator('[data-local-scan-choose="true"]').click();
    await page.locator('[data-local-plugin-row="community.alpha"]').waitFor();
    expect(await page.locator('[data-local-scan-error="true"]').count()).toBe(0);

    holdLocalPreview = true;
    await page.locator('[data-local-plugin-checkbox="community.alpha"]').click();
    await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
    await page.locator('[data-local-batch-preview="true"]').click();
    await page.locator('[data-batch-plugin-panel="true"][data-batch-phase="previewing"]').waitFor();
    await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
    expect(await page.locator('[data-batch-plugin-panel="true"]').count()).toBe(0);
    holdLocalPreview = false;
    releaseLocalPreview?.();
    await page.waitForTimeout(80);
    expect(await page.locator('[data-batch-plugin-panel="true"]').count()).toBe(0);

    await page.locator('[data-local-plugin-checkbox="community.beta"]').click();
    await page.locator('[data-local-batch-preview="true"]').click();
    await page.locator('[data-batch-plugin-panel="true"][data-batch-phase="ready"]').waitFor();
    expect(await page.locator('[data-batch-confirm-install="true"]').isDisabled()).toBe(true);
    expect(await page.locator('[data-batch-plugin-panel="true"] [role="alert"]').count()).toBe(1);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
