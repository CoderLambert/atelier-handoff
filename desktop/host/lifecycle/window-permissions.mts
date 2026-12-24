/**
 * @file 判定工作台渲染进程的权限检查与请求放行策略。
 * @implementation 仅对可信工作台来源放行麦克风（仅音频）与剪贴板读写权限，隔离非可信来源与未授权设备请求。
 * @updated 2026-12-04T23:44:00+08:00
 */

const WORKBENCH_CLIPBOARD_PERMISSIONS = new Set(['clipboard-sanitized-write', 'clipboard-read']);

export function isTrustedOriginUrl(url: string | undefined, trustedOrigin: string): boolean {
  if (!url || !trustedOrigin) return false;
  try {
    return new URL(url).origin === trustedOrigin;
  } catch {
    return false;
  }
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
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
