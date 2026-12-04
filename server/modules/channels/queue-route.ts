/**
 * @file 兼容重导出通道队列路由校验函数。
 * @implementation 实际实现已下沉至 server/db/channel-queue-route.ts，消除 runs 与 channels 的双向依赖。
 * @updated 2026-12-04T09:05:00Z
 */
export * from '#server/infra/store/channel-queue-route.js';
