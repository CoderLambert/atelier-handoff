/**
 * @file 兼容重导出 Magpie 模型映射目录。
 * @implementation 实际实现已下沉至 server/modules/providers/magpie-models.ts，消除 providers 与 gateway 的双向依赖。
 * @updated 2026-12-04T09:05:00Z
 */
export * from '#server/modules/providers/index.js';
