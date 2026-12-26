/**
 * @file 复用 @atelier/plugin-sdk/worker 共享 SSRF 与云元数据端点安全校验底座。
 * @implementation 直接重导出共享单源 URL 守卫包装函数，确保与 shared/security/url-guard.ts 保持零偏差。
 * @updated 2026-12-26T03:30:00-06:00
 */
export {
  isBlockedIpAddress,
  isIpLiteralHost,
  validateRequestUrlSafety,
  validateWebSocketUrlSafety,
  type UrlSafetyResult,
} from '@atelier/plugin-sdk/worker';
