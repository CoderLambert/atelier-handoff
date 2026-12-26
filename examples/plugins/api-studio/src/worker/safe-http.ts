/**
 * @file 透传共享 @atelier/plugin-sdk/worker-http 安全 HTTP/HTTPS 传输适配层。
 * @implementation 复用 server/infra/net/safe-http.ts 的 Pinned DNS Lookup 与 createSafeTransport，消除插件间重复实现。
 * @updated 2026-12-26T04:55:00-06:00
 */
export {
  buildSafeLookup,
  checkResolvedDnsSafety,
  createSafeTransport,
  isSsrfBlockedError,
  pinnedFetch,
  type DnsLookupFn,
  type SafeTransportOptions,
} from '@atelier/plugin-sdk/worker-http';
