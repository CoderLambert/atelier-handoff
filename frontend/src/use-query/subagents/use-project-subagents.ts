/**
 * @file 提供按项目和模式隔离的子代理目录订阅。
 * @implementation 按需读取完整目录响应，透传取消信号并在重连时刷新。
 * @updated 2026-12-31T22:23:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { projectSubagents } from '@/api/subagents';

export const subagentProjectKey = (projectId: string) => ['subagents', projectId] as const;
export function useProjectSubagents(
  projectId: string,
  mode: 'readonly' | 'edit',
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...subagentProjectKey(projectId), mode],
    enabled: enabled && Boolean(projectId),
    meta: { refreshOnSseReconnect: true },
    queryFn: ({ signal }) => projectSubagents(projectId, mode, signal),
  });
}
