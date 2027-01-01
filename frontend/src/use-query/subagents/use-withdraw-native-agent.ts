/**
 * @file 以已确认快照撤回最近一次 Atelier 原生角色文件操作。
 * @implementation 操作结束后刷新项目目录，不重放未收到回执的请求。
 * @updated 2027-01-02T01:20:33+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { manageSubagent } from '@/api/subagents';
import { subagentProjectKey } from './use-project-subagents';

export function useWithdrawNativeAgent(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...subagentProjectKey(projectId), 'withdraw'],
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (input: { id: string; version: string; signal: AbortSignal }) => {
      const { signal, ...file } = input;
      return manageSubagent(projectId, { action: 'withdraw', confirmed: true, ...file }, signal);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: subagentProjectKey(projectId) });
    },
  });
}
