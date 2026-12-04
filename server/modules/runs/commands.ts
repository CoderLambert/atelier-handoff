/**
 * @file 兼容重导出本地可执行命令探测辅助函数。
 * @implementation 实际实现已下沉至 server/infra/tools/commands.ts，避免 gateway 反向依赖 runs 域。
 * @updated 2026-12-04T09:05:00Z
 */
export * from '#server/infra/tools/commands.js';
