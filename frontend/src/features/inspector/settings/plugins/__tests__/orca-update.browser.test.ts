/**
 * @file 验证从已安装 Orca 插件检查同版本本机适配包更新。
 * @implementation 通过浏览器检查双语预览、来源页签隐藏及沿用原授权或新增权限确认时的实际请求。
 * @updated 2027-01-01T02:35:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { readJsonBody, sendJsonResponse } from '#e2e/drivers/component-bundle.js';

const id = 'orca.excalidraw';
const version = '2.7.0';
const source = { kind: 'local', path: '/fixture/orca/draw' };
const manifest = {
  id,
  name: 'Excalidraw',
  description: 'Drawing fixture',
  apiVersion: 1,
  version,
  trustLevel: 'trusted-host',
  permissions: ['storage'],
  uiBundle: 'dist/client/index.mjs',
};
const installed = {
  id,
  manifest,
  source,
  trustLevel: 'trusted-host',
  packageDigest: 'a'.repeat(64),
  grantedPermissions: ['storage'],
  installedAt: '2027-01-01T01:00:00Z',
  updatedAt: '2027-01-01T01:00:00Z',
};

for (const locale of ['zh-CN', 'en'] as const) {
  test(`installed Orca adapter update keeps local trust workflow (${locale})`, async ({
    page,
    mountBundle,
  }) => {
    const zh = locale === 'zh-CN';
    // Cover both trust decisions returned by the installer.
    const requiresTrustedHostApproval = !zh;
    const permissions = requiresTrustedHostApproval ? ['storage', 'workspace-events'] : ['storage'];
    const preview = {
      manifest: { ...manifest, permissions },
      source,
      existingVersion: version,
      trustLevel: 'trusted-host',
      existingTrustLevel: 'trusted-host',
      requiresTrustedHostApproval,
      addedPermissions: permissions.slice(1),
      files: ['dist/client/index.mjs'],
      totalBytes: 128,
      packageDigest: 'b'.repeat(64),
    };
    const requests: unknown[] = [];
    await mountBundle({
      entryCode: `
        import React,{useState} from 'react';
        import {createRoot} from 'react-dom/client';
        import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
        import {TooltipProvider} from '@components/ui/tooltip';
        import {ExternalPluginInstallDialog, ExternalPluginRowActions} from '@features/inspector/settings/plugins/external-plugin-manager';
        import {initializeUiLanguage} from '@/i18n';
        import {STORAGE_KEYS} from '@/app/storage-keys';
        localStorage.setItem(STORAGE_KEYS.uiLanguage,${JSON.stringify(locale)});
        await initializeUiLanguage();
        function Harness() {
          const [update,setUpdate]=useState();
          return <><ExternalPluginRowActions installed={${JSON.stringify(installed)}} onError={console.error}
            onUpgradeReady={(source,preview)=>setUpdate({source,preview})} />
            <ExternalPluginInstallDialog open={Boolean(update)} onOpenChange={()=>setUpdate(undefined)}
              allowTrustedHostPlugins initialSource={update?.source} initialPreview={update?.preview}/></>;
        }
        createRoot(document.getElementById('app')).render(<QueryClientProvider client={new QueryClient()}>
          <TooltipProvider><Harness/></TooltipProvider></QueryClientProvider>);`,
      onRequest: async (req, res, url) => {
        if (url.pathname === '/api/bootstrap')
          return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
        if (url.pathname === '/api/plugins/external/check-update')
          return sendJsonResponse(res, 200, {
            pluginId: id,
            hasUpdate: true,
            currentVersion: version,
            latestVersion: version,
            addedPermissions: preview.addedPermissions,
            preview,
          });
        if (url.pathname === '/api/plugins/external/install') {
          requests.push(await readJsonBody(req));
          return sendJsonResponse(res, 200, { installed, upgraded: true });
        }
        return sendJsonResponse(res, 404, {});
      },
    });
    await page.getByRole('button', { name: zh ? '检查更新' : 'Check updates' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading').first()).toHaveText(
      zh ? '更新 Excalidraw 白板' : 'Update Excalidraw',
    );
    await expect(dialog.getByRole('tablist')).toHaveCount(0);
    await expect(dialog).toContainText(
      zh
        ? '上游版本仍为 v2.7.0，本机适配包内容已更新。'
        : 'The upstream version remains v2.7.0. The local adapter contents have changed.',
    );
    await expect(dialog).not.toContainText(zh ? '升级至 v2.7.0' : 'upgrade to v2.7.0');
    const apply = dialog.getByRole('button', {
      name: zh ? '更新适配包' : 'Approve and update adapter',
      exact: true,
    });
    if (requiresTrustedHostApproval) {
      await expect(apply).toBeDisabled();
      await dialog.getByRole('switch').click();
    }
    await apply.click();
    await expect
      .poll(() => requests)
      .toEqual([
        {
          source: 'local:' + source.path,
          expectedDigest: preview.packageDigest,
          grantedPermissions: permissions,
          confirmPermissions: true,
          ...(requiresTrustedHostApproval ? { confirmTrustedHost: true } : { devReload: true }),
        },
      ]);
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText(zh ? '发现本机适配包更新' : 'Local adapter update available'),
    ).toBeVisible();
  });
}
