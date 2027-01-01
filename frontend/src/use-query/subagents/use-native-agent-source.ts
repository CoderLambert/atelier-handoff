/**
 * @file 按目录版本读取待管理的原生项目角色。
 * @implementation 对话框持有独立快照，关闭即取消读取和释放原文。
 * @updated 2027-01-02T01:20:33+08:00
 */
import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { manageSubagent } from '@/api/subagents';

export function useNativeAgentSource(projectId: string, id: string, version: string) {
  const editor = useId();
  return useQuery({
    queryKey: ['subagent-source', projectId, id, version, editor],
    queryFn: ({ signal }) => manageSubagent(projectId, { action: 'read', id, version }, signal),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    networkMode: 'always',
  });
}
