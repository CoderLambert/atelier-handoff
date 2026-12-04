/**
 * @file 兼容重导出会话消费者作用域解析工具。
 * @implementation 实际实现已下沉至 server/db/consumer-scope.ts，消除 git 与 runs 的双向依赖。
 * @updated 2026-12-04T09:05:00Z
 */
export * from '#server/infra/store/consumer-scope.js';
