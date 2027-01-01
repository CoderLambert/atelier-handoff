/**
 * @file 以已确认快照更新项目原生角色描述。
 * @implementation 不重试可能已落盘的修改，重新查询项目中各模式目录以核实最新状态。
 * @updated 2027-01-02T01:20:33+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { manageSubagent } from '@/api/subagents';
import { subagentProjectKey } from './use-project-subagents';

export function useUpdateNativeDescription(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...subagentProjectKey(projectId), 'update-description'],
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (input: { id: string; version: string; markdown: string; signal: AbortSignal }) => {
      const { signal, ...file } = input;
      return manageSubagent(projectId, { action: 'update', confirmed: true, ...file }, signal);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: subagentProjectKey(projectId) });
    },
  });
}
