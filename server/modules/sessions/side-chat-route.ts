/**
 * @file 兼容重导出侧边讨论模型路由指纹函数。
 * @implementation 实际实现已下沉至 server/infra/agent/side-chat-route.ts，消除 runs 与 sessions 的双向依赖。
 * @updated 2026-12-04T09:05:00Z
 */
export * from '#server/infra/agent/side-chat-route.js';
