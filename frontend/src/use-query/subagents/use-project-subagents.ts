/**
 * @file 提供按项目和模式隔离的子代理目录订阅。
 * @implementation 按需读取完整目录响应，透传取消信号并在重连时刷新。
 * @updated 2027-01-02T02:12:00+08:00
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { projectSubagents, setRoleDelegation } from '@/api/subagents';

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

export function useRoleDelegation(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...subagentProjectKey(projectId), 'auto'],
    retry: false,
    networkMode: 'always',
    mutationFn: (input: { id: string; version: string; enabled: boolean }) =>
      setRoleDelegation(projectId, input, input.enabled),
    onSettled: () => client.invalidateQueries({ queryKey: subagentProjectKey(projectId) }),
  });
}
