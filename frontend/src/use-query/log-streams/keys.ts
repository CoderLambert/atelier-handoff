/**
 * @file 统一管理通用实时任务日志流（LogStream）的 TanStack Query 缓存键。
 * @implementation 按 streamId、作用域筛选条件与偏移参数构造精确缓存键，避免全局粗粒度失效。
 * @updated 2026-12-26T12:25:00+08:00
 */
export interface LogStreamScopeQuery {
  readonly projectId?: string;
  readonly scopeKind?: string;
  readonly scopeId?: string;
  readonly scopePrefix?: string;
  readonly limit?: number;
}

export const logStreamKeys = {
  all: ['log-streams'] as const,
  lists: () => ['log-streams', 'list'] as const,
  list: (filter: LogStreamScopeQuery) => ['log-streams', 'list', filter] as const,
  metas: () => ['log-streams', 'meta'] as const,
  meta: (streamId: string) => ['log-streams', 'meta', streamId] as const,
  outputPage: (streamId: string, offset: number) =>
    ['log-streams', 'output', streamId, offset] as const,
};
