/**
 * @file 提供 Tier 2 受信宿主扩展加载器的 URL 构造、摘要准入校验、幂等释放绑定与带超时的停用辅助函数。
 * @implementation 抽离无状态辅助逻辑以保持 TrustedHostPluginLoader 职责聚焦，并为插件 deactivate() 施加有界超时兜底以防阻塞总开关软刷新。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { githubPluginVersionKey } from '@shared/plugins/external-manifest';
import type { AtelierTrustedPluginModule, InstalledExternalPlugin } from '@shared/plugins';
import type { PluginDisposableStore } from '../lifecycle';

export const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;
export const DEFAULT_DEACTIVATE_TIMEOUT_MS = 1500;

export function buildTrustedAssetUrl(
  plugin: InstalledExternalPlugin,
  relativePath: string,
  projectId?: string | null,
): string {
  const versionKey =
    plugin.source.kind === 'github'
      ? githubPluginVersionKey(plugin.source, plugin.packageDigest)
      : DIGEST_64_HEX.test(plugin.packageDigest)
        ? `local-${plugin.packageDigest.slice(0, 16)}`
        : 'local';
  const segments = relativePath
    .replace(/^\/+/u, '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment));
  const basePath = `/api/plugins/${encodeURIComponent(plugin.id)}/trusted-assets/${encodeURIComponent(versionKey)}/${segments.join('/')}`;
  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  if (plugin.packageDigest) params.set('digest', plugin.packageDigest.slice(0, 12));
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function isApprovedTrustedHost(plugin: InstalledExternalPlugin): boolean {
  return (
    plugin.trustLevel === 'trusted-host' &&
    Boolean(plugin.manifest.uiBundle) &&
    DIGEST_64_HEX.test(plugin.packageDigest) &&
    plugin.trustedApprovedDigest === plugin.packageDigest
  );
}

export function bindDisposable(disposables: PluginDisposableStore, unsub: () => void): () => void {
  let disposed = false;
  const invokeOnce = () => {
    if (disposed) return;
    disposed = true;
    unsub();
  };
  const detach = disposables.add(invokeOnce);
  return () => {
    if (disposed) return;
    detach();
    invokeOnce();
  };
}

export async function runBoundedDeactivate(
  mod: AtelierTrustedPluginModule,
  timeoutMs: number,
): Promise<void> {
  if (typeof mod.deactivate !== 'function') return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve(mod.deactivate()),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(1, timeoutMs));
      }),
    ]);
  } catch {
    /* Isolate plugin deactivate errors during host cleanup. */
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
