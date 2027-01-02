/**
 * @file 提供插件宿主拆分单测共享的测试夹具与受信插件构造辅助函数。
 * @implementation 集中维护桌面插件环境常量与 InstalledExternalPlugin 受信宿主夹具工厂，避免各能力域测试文件重复拼装大段静态 manifest。
 * @updated 2027-01-01T22:50:00-08:00
 */
import type { InstalledExternalPlugin, PluginPermission } from '@shared/plugins';

export const DESKTOP_PLUGIN_ENV = {
  isDesktopHost: true,
  supportsNativeBrowser: true,
  supportsPtyTerminal: true,
  supportsLocalGit: true,
  supportsSideChat: true,
} as const;

export interface TrustedHostPluginFixtureOptions {
  readonly id: string;
  readonly name?: string;
  readonly description?: string;
  readonly version?: string;
  readonly digest?: string;
  readonly icon?: InstalledExternalPlugin['manifest']['icon'];
  readonly permissions?: PluginPermission[];
  readonly contributes?: InstalledExternalPlugin['manifest']['contributes'];
  readonly serverEntry?: string;
  readonly hasServerEntry?: boolean;
  readonly includeAssetBaseUrl?: boolean;
  readonly installedAt?: string;
}

export function createTrustedHostPlugin(
  options: TrustedHostPluginFixtureOptions,
): InstalledExternalPlugin {
  const digest = options.digest ?? 'a'.repeat(64);
  const permissions = options.permissions ?? ['workspace-fs:read'];
  const timestamp = options.installedAt ?? '2026-12-17T00:00:00.000Z';

  return {
    id: options.id,
    manifest: {
      id: options.id,
      name: options.name ?? options.id,
      description: options.description ?? 'Test trusted plugin',
      version: options.version ?? '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: options.icon ?? 'puzzle',
      defaultEnabled: true,
      permissions,
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      ...(options.serverEntry ? { serverEntry: options.serverEntry } : {}),
      contributes: options.contributes ?? {},
    },
    source: { kind: 'local', path: `/tmp/${options.id}` },
    packageDigest: digest,
    grantedPermissions: permissions,
    trustLevel: 'trusted-host',
    trustedApprovedAt: timestamp,
    trustedApprovedDigest: digest,
    installedAt: timestamp,
    updatedAt: timestamp,
    ...(options.includeAssetBaseUrl === false
      ? {}
      : { assetBaseUrl: `/plugin-assets/${options.id}/local` }),
    hasServerEntry: options.hasServerEntry ?? false,
  };
}
