/**
 * @file 定义项目工单领域 TanStack Query 键与 API 端点。
 * @implementation 按全量列表、项目筛选与单工单详情划分缓存键，供看板查询与 SSE 失效共用。
 * @updated 2026-12-07T07:21:00-06:00
 */
export const ticketKeys = {
  all: ['tickets'] as const,
  list: (projectId?: string) => ['tickets', 'list', projectId ?? 'all'] as const,
  detail: (id: string) => ['tickets', 'detail', id] as const,
};

export function ticketListEndpoint(projectId?: string): string {
  return projectId ? `/api/tickets?projectId=${encodeURIComponent(projectId)}` : '/api/tickets';
}

export function ticketDetailEndpoint(id: string): string {
  return `/api/tickets/${encodeURIComponent(id)}`;
}

export function ticketActionEndpoint(
  id: string,
  action:
    | 'start'
    | 'confirm-plan'
    | 'skip-plan'
    | 'review'
    | 'fix'
    | 'accept'
    | 'cleanup-worktree'
    | 'cancel'
    | 'restore',
): string {
  return `/api/tickets/${encodeURIComponent(id)}/${action}`;
}
