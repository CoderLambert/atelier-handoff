/**
 * @file 查询 Git 分支对比单文件的前后文本对（用于 Monaco CodeDiffEditor）。
 * @implementation 复用 React Query api 客户端与 gitCompareFilePairResponse 契约，按 worktreeId/baseRef/headRef/path 隔离缓存键。
 * @updated 2026-12-29T20:50:00-06:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitCompareFilePairResponse } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const COMPARE_STALE_MS = 60_000;

export function useGitCompareFilePair(
  projectId: string,
  worktreeId: string,
  baseRef: string,
  headRef: string,
  path: string | undefined,
  previousPath?: string,
  enabled = true,
) {
  const active = Boolean(enabled && projectId && worktreeId && baseRef && headRef && path);
  return useQuery({
    queryKey: [
      ...gitKeys.project(projectId),
      'compare-file-pair',
      worktreeId,
      baseRef,
      headRef,
      path ?? '',
      previousPath ?? '',
    ] as const,
    queryFn: active
      ? ({ signal }) => {
          const search = new URLSearchParams({
            worktreeId,
            baseRef,
            headRef,
            path: path ?? '',
          });
          if (previousPath) search.set('previousPath', previousPath);
          const query = search.toString();
          return api(`${gitUrl(projectId)}/compare-file-pair?${query}`, {
            signal,
            schema: gitCompareFilePairResponse,
          });
        }
      : skipToken,
    staleTime: COMPARE_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
