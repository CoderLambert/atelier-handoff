/**
 * @file 查询单个文件的整文件 Git Blame 连续提交块。
 * @implementation 复用 React Query api 客户端与 gitFileBlameResponse 契约，按 worktreeId/path/ref 隔离缓存键。
 * @updated 2026-12-29T21:15:00-06:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitFileBlameResponse } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const FILE_BLAME_STALE_MS = 60_000;

export function useGitFileBlame(
  projectId: string,
  worktreeId: string,
  path: string,
  ref?: string,
  enabled = true,
) {
  const active = Boolean(enabled && projectId && worktreeId && path);
  return useQuery({
    queryKey: [...gitKeys.project(projectId), 'file-blame', worktreeId, path, ref ?? ''] as const,
    queryFn: active
      ? ({ signal }) => {
          const params = new URLSearchParams({ worktreeId, path });
          if (ref) params.set('ref', ref);
          return api(`${gitUrl(projectId)}/file-blame?${params.toString()}`, {
            signal,
            schema: gitFileBlameResponse,
          });
        }
      : skipToken,
    staleTime: FILE_BLAME_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
