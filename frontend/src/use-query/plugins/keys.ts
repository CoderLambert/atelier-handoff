/**
 * @file 定义工作台插件设置、外部插件目录、运行态诊断与通用插件存储的 TanStack Query 缓存键。
 * @implementation 集中维护插件域查询键，供查询 Hook、更新 Mutation 与全局 SSE 事件失效层共享。
 * @updated 2026-12-20T02:08:00-08:00
 */
export const pluginKeys = {
  all: ['plugins'] as const,
  settings: ['plugins', 'settings'] as const,
  diagnostics: ['plugins', 'diagnostics'] as const,
  storage: (pluginId: string, scope: string, prefix?: string) =>
    ['plugins', 'storage', pluginId, scope, prefix ?? ''] as const,
};
