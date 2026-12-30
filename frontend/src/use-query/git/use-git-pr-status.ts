/**
 * @file 查询当前工作树分支关联的 GitHub PR 与 CI 检查状态。
 * @implementation 通过 React Query 调用 GET /git/pr-status，使用 gitPrCurrentResponse 契约校验并按 worktreeId/branch 隔离缓存键。
 * @updated 2026-12-29T21:15:00-06:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitPrCurrentResponse } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const PR_STATUS_STALE_MS = 60_000;

export function useGitPrStatus(
  projectId: string,
  worktreeId: string,
  branch?: string | null,
  enabled = true,
) {
  const active = Boolean(enabled && projectId && worktreeId);
  const normalizedBranch = branch?.trim() || undefined;
  return useQuery({
    queryKey: [
      ...gitKeys.project(projectId),
      'pr-status',
      worktreeId,
      normalizedBranch ?? '',
    ] as const,
    queryFn: active
      ? ({ signal }) => {
          const params = new URLSearchParams({ worktreeId });
          if (normalizedBranch) params.set('branch', normalizedBranch);
          return api(`${gitUrl(projectId)}/pr-status?${params.toString()}`, {
            signal,
            schema: gitPrCurrentResponse,
          });
        }
      : skipToken,
    staleTime: PR_STATUS_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
