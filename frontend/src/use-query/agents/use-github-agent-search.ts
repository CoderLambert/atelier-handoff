/**
 * @file 检索已知 GitHub 智能体/Subagent 仓库文件的 TanStack Query Hook。
 * @implementation 调用 GET /api/agents/github/search，按仓库与关键词缓存检索结果。
 * @updated 2026-12-11T07:22:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import type { GithubAgentSearchResponse } from '@shared/agents/github-import';
import { apiLegacy } from '@/api/client';

export function useGithubAgentSearch(params: { repoId: string; query: string }, enabled: boolean) {
  return useQuery({
    queryKey: ['agents', 'github', 'search', params.repoId, params.query] as const,
    queryFn: ({ signal }) => {
      const search = new URLSearchParams();
      if (params.repoId && params.repoId !== 'all') search.set('repo', params.repoId);
      if (params.query.trim()) search.set('q', params.query.trim());
      const qs = search.toString();
      return apiLegacy<GithubAgentSearchResponse>(
        `/api/agents/github/search${qs ? `?${qs}` : ''}`,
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
