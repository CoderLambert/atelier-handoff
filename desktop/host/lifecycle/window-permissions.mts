/**
 * @file 判定工作台渲染进程的权限检查与请求放行策略。
 * @implementation 校验存活的工作台主框架与请求来源一致，仅放行其音频媒体及剪贴板权限。
 * @updated 2027-01-01T03:11:25+08:00
 */
import { tryParseUrl } from '#shared/security/url-guard.js';

const WORKBENCH_CLIPBOARD_PERMISSIONS = new Set(['clipboard-sanitized-write', 'clipboard-read']);

export function isTrustedOriginUrl(
  url: string | undefined,
  trustedOrigin: string | undefined,
): boolean {
  if (!url || !trustedOrigin) return false;
  const parsed = tryParseUrl(url);
  return parsed !== null && parsed.origin === trustedOrigin;
}

interface WindowPermissionOwner {
  isDestroyed(): boolean;
  readonly mainFrame: { readonly origin: string };
}
export function isWorkbenchPermissionFrame(
  owner: WindowPermissionOwner,
  sender: WindowPermissionOwner | null,
  isMainFrame: boolean,
  requestingUrl: string | undefined,
  trustedOrigin: string | undefined,
): boolean {
  return (
    sender === owner &&
    !owner.isDestroyed() &&
    isMainFrame &&
    owner.mainFrame.origin === trustedOrigin &&
    isTrustedOriginUrl(requestingUrl, trustedOrigin)
  );
}

export function isWorkbenchPermissionAllowed(permission: string, isTrusted: boolean): boolean {
  if (!isTrusted) return false;
  return permission === 'media' || WORKBENCH_CLIPBOARD_PERMISSIONS.has(permission);
}

export function isWorkbenchPermissionRequestAllowed(
  permission: string,
  isTrusted: boolean,
  mediaTypes?: readonly string[],
): boolean {
  if (!isTrusted) return false;
  if (permission === 'media') {
    return !mediaTypes || mediaTypes.every((type) => type === 'audio');
  }
  return WORKBENCH_CLIPBOARD_PERMISSIONS.has(permission);
}

export function isAllowedExternalOpenUrl(url: string | undefined): boolean {
  if (!url) return false;
  const parsed = tryParseUrl(url);
  return parsed !== null && (parsed.protocol === 'https:' || parsed.protocol === 'http:');
}
