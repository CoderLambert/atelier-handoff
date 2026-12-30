/**
 * @file 查询单个文件的 --follow Git 提交历史（支持分页）。
 * @implementation 复用 React Query api 客户端与 gitFileHistoryResponse 契约，按 worktreeId/path/limit/offset 隔离缓存键。
 * @updated 2026-12-29T21:15:00-06:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitFileHistoryResponse } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const FILE_HISTORY_STALE_MS = 60_000;

export function useGitFileHistory(
  projectId: string,
  worktreeId: string,
  path: string,
  options?: { limit?: number; offset?: number; enabled?: boolean },
) {
  const limit = options?.limit ?? 25;
  const offset = options?.offset ?? 0;
  const enabled = options?.enabled ?? true;
  const active = Boolean(enabled && projectId && worktreeId && path);
  return useQuery({
    queryKey: [
      ...gitKeys.project(projectId),
      'file-history',
      worktreeId,
      path,
      limit,
      offset,
    ] as const,
    queryFn: active
      ? ({ signal }) => {
          const params = new URLSearchParams({
            worktreeId,
            path,
            limit: String(limit),
            offset: String(offset),
          });
          return api(`${gitUrl(projectId)}/file-history?${params.toString()}`, {
            signal,
            schema: gitFileHistoryResponse,
          });
        }
      : skipToken,
    staleTime: FILE_HISTORY_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
