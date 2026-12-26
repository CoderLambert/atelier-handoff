/**
 * @file 判定工作台渲染进程的权限检查与请求放行策略。
 * @implementation 仅对可信工作台来源放行麦克风（仅音频）与剪贴板读写权限，并复用单源 tryParseUrl 隔离畸形或非可信来源。
 * @updated 2026-12-25T23:57:00-06:00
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
