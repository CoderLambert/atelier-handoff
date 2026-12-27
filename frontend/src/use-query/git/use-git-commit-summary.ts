/**
 * @file 读取快速提交弹窗所需的暂存区与全工作区统计汇总。
 * @implementation 按项目与工作树查询目标分支、文件数与增删行数，仅在弹窗打开时拉取最新统计。
 * @updated 2026-12-02T01:43:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitCommitSummary } from '@shared/git/git-workbench';
import { gitKeys, gitTreeUrl } from './keys';

export function useGitCommitSummary(projectId: string, treeId: string, enabled: boolean) {
  return useQuery({
    queryKey: gitKeys.commitSummary(projectId, treeId),
    enabled,
    staleTime: 0,
    gcTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) =>
      await api(gitTreeUrl(projectId, treeId) + '/commit-summary', {
        signal,
        schema: gitCommitSummary,
      }),
  });
}
