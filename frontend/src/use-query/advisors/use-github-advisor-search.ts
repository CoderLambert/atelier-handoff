/**
 * @file 检索已知开源 GitHub 顾问仓库文件的 TanStack Query Hook。
 * @implementation 调用 GET /api/advisors/github/search，按仓库与关键词缓存检索结果。
 * @updated 2026-12-11T06:04:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import type { GithubAdvisorSearchResponse } from '@shared/advisors';
import { apiLegacy } from '@/api/client';

export function useGithubAdvisorSearch(
  params: { repoId: string; query: string },
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['advisors', 'github', 'search', params.repoId, params.query] as const,
    queryFn: ({ signal }) => {
      const search = new URLSearchParams();
      if (params.repoId && params.repoId !== 'all') search.set('repo', params.repoId);
      if (params.query.trim()) search.set('q', params.query.trim());
      const qs = search.toString();
      return apiLegacy<GithubAdvisorSearchResponse>(
        `/api/advisors/github/search${qs ? `?${qs}` : ''}`,
        {
          signal,
        },
      );
    },
    enabled,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
