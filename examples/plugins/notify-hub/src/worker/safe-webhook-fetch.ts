/**
 * @file 透传共享 @atelier/plugin-sdk/worker-http 安全出站 Webhook 投递模块。
 * @implementation 复用 server/infra/net/safe-http.ts 的 safeWebhookPost（Pinned DNS + 逐跳重定向校验），消除重复实现。
 * @updated 2026-12-26T04:55:00-06:00
 */
export {
  safeWebhookPost,
  type SafeWebhookPostOptions,
  type SafeWebhookResponse,
  type WebhookDnsLookupFn,
} from '@atelier/plugin-sdk/worker-http';
