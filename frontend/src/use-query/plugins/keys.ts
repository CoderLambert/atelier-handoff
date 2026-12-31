/**
 * @file 定义工作台插件设置、外部插件目录、运行态诊断与通用插件存储的 TanStack Query 缓存键。
 * @implementation 按项目、运行和版本隔离记忆回查，维护插件设置、诊断与存储键。
 * @updated 2027-01-01T01:06:00+08:00
 */
export const pluginKeys = {
  all: ['plugins'] as const,
  settings: ['plugins', 'settings'] as const,
  diagnostics: ['plugins', 'diagnostics'] as const,
  memory: (projectId: string, runId: string, revisions: string[], include: string[]) =>
    ['plugins', 'memory', projectId, runId, revisions, include] as const,
  storage: (pluginId: string, scope: string, prefix?: string) =>
    ['plugins', 'storage', pluginId, scope, prefix ?? ''] as const,
};
