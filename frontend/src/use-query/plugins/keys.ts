/**
 * @file 定义工作台插件设置与外部插件目录的 TanStack Query 缓存键。
 * @implementation 集中维护插件域查询键，供查询 Hook、更新 Mutation 与全局 SSE 事件失效层共享。
 * @updated 2026-12-17T11:45:00+08:00
 */
export const pluginKeys = {
  all: ['plugins'] as const,
  settings: ['plugins', 'settings'] as const,
};
