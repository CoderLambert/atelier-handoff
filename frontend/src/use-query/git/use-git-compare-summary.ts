/**
 * @file 查询 Git 分支对比（baseRef...headRef）摘要与变更文件清单。
 * @implementation 复用 React Query api 客户端与 gitCompareSummary 契约，按 worktreeId/baseRef/headRef/ignoreWhitespace 隔离缓存键。
 * @updated 2026-12-29T20:50:00-06:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitCompareSummary } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const COMPARE_STALE_MS = 60_000;

export function useGitCompareSummary(
  projectId: string,
  worktreeId: string,
  baseRef: string,
  headRef: string,
  ignoreWhitespace: boolean,
  enabled = true,
) {
  const active = Boolean(enabled && projectId && worktreeId && baseRef && headRef);
  return useQuery({
    queryKey: [
      ...gitKeys.project(projectId),
      'compare-summary',
      worktreeId,
      baseRef,
      headRef,
      ignoreWhitespace,
    ] as const,
    queryFn: active
      ? ({ signal }) => {
          const query = new URLSearchParams({
            worktreeId,
            baseRef,
            headRef,
            ignoreWhitespace: String(ignoreWhitespace),
          }).toString();
          return api(`${gitUrl(projectId)}/compare-summary?${query}`, {
            signal,
            schema: gitCompareSummary,
          });
        }
      : skipToken,
    staleTime: COMPARE_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
