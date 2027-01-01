/**
 * @file 通过真实两阶段预览与安装 API 将仓库内本地官方插件安装到当前 E2E 隔离运行时。
 * @implementation 依次调用 POST /api/plugins/external/preview、按需开启 allowTrustedHostPlugins（PATCH /api/settings/plugins）并调用 POST /api/plugins/external/install，首次安装和重装都按预览的信任等级显式确认。
 * @updated 2027-01-01T01:12:00+08:00
 */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { REPO_ROOT } from '#e2e/drivers/env.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import {
  externalPluginInstallResponseSchema,
  externalPluginPreviewResponseSchema,
  type ExternalPluginInstallResponse,
} from '#shared/plugins/external-api.js';

export async function seedLocalPlugin(
  page: Page,
  pluginDirName: string,
): Promise<ExternalPluginInstallResponse> {
  const pluginAbsPath = join(REPO_ROOT, 'examples', 'plugins', pluginDirName);
  const source = `local:${pluginAbsPath}`;
  const csrfToken = await readBootstrapCsrfToken(page);

  const previewRes = await pageApiRequest(page, '/api/plugins/external/preview', {
    method: 'POST',
    csrfToken,
    body: { source },
  });
  if (!previewRes.ok || !previewRes.json) {
    throw new Error(
      `Failed to preview local plugin "${pluginDirName}" (status=${String(previewRes.status)}): ${previewRes.text}`,
    );
  }
  const preview = externalPluginPreviewResponseSchema.parse(previewRes.json);

  if (preview.requiresTrustedHostApproval) {
    const trustRes = await pageApiRequest(page, '/api/settings/plugins', {
      method: 'PATCH',
      csrfToken,
      body: { allowTrustedHostPlugins: true },
    });
    if (!trustRes.ok) {
      throw new Error(
        `Failed to enable allowTrustedHostPlugins before installing "${pluginDirName}" (status=${String(trustRes.status)}): ${trustRes.text}`,
      );
    }
  }

  const installRes = await pageApiRequest(page, '/api/plugins/external/install', {
    method: 'POST',
    csrfToken,
    body: {
      source,
      expectedDigest: preview.packageDigest,
      grantedPermissions: preview.manifest.permissions,
      confirmPermissions: true,
      ...(preview.trustLevel === 'trusted-host' ? { confirmTrustedHost: true } : {}),
    },
  });
  if (!installRes.ok || !installRes.json) {
    throw new Error(
      `Failed to install local plugin "${pluginDirName}" (status=${String(installRes.status)}): ${installRes.text}`,
    );
  }

  return externalPluginInstallResponseSchema.parse(installRes.json);
}
