/**
 * @file 提供共享插件 Worker 出站请求 SSRF 与云元数据端点安全校验底座。
 * @implementation 直接复用 shared/security/url-guard.ts 单源判定算法，保证所有插件出站 HTTP/WebSocket 与云元数据拦截策略与宿主完全等价。
 * @updated 2026-12-26T03:28:00-06:00
 */
import { isCloudMetadataIpOrHost, isIpLiteralHost } from '../../security/url-guard.js';

export { isIpLiteralHost };

export function isBlockedIpAddress(ip: string): boolean {
  if (!isIpLiteralHost(ip)) return false;
  return isCloudMetadataIpOrHost(ip);
}

export interface UrlSafetyResult {
  allowed: boolean;
  reason?: string;
  parsed?: URL;
}

export function validateRequestUrlSafety(
  rawUrl: string,
  options?: { blockCloudMetadata?: boolean; allowedProtocols?: readonly string[] },
): UrlSafetyResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Request URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, reason: `Invalid URL format: ${trimmed}` };
  }

  const allowedProtocols = options?.allowedProtocols ?? ['http:', 'https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    const label = allowedProtocols.map((p) => `${p}//`).join(' and ');
    return {
      allowed: false,
      reason: `Unsupported URL protocol "${parsed.protocol}". Only ${label} are allowed.`,
    };
  }

  if (options?.blockCloudMetadata !== false && isCloudMetadataIpOrHost(parsed.hostname)) {
    return {
      allowed: false,
      reason: `Blocked SSRF target "${parsed.hostname}" (link-local / cloud metadata endpoint is restricted).`,
    };
  }

  return { allowed: true, parsed };
}

export function validateWebSocketUrlSafety(
  rawUrl: string,
  options?: { blockCloudMetadata?: boolean },
): UrlSafetyResult {
  return validateRequestUrlSafety(rawUrl, {
    blockCloudMetadata: options?.blockCloudMetadata,
    allowedProtocols: ['ws:', 'wss:'],
  });
}
