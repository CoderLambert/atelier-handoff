/**
 * @file 按本机提交分页查询 Git 历史，--first-parent 模式走 graph-history 并完整保留检索筛选参数。
 * @implementation 固定当前视图的基线 SHA，按服务端游标加载后续提交；常规模式走 /history 保留 authors 与 totalCount，启用 firstParent 时走 /graph-history。
 * @updated 2026-12-29T22:02:00-06:00
 */
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitHistorySchema, type GitHistoryQuery } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

export function useGitHistory(projectId: string, oid?: string, filters?: GitHistoryQuery) {
  const query = filters?.query?.trim();
  const author = filters?.author?.trim();
  const since = filters?.since?.trim();
  const firstParent = filters?.firstParent === true;

  return useInfiniteQuery({
    queryKey: gitKeys.history(projectId, oid, filters),
    enabled: !!oid,
    initialPageParam: 0,
    queryFn: ({ signal, pageParam }) => {
      const params = new URLSearchParams({ oid: oid ?? '', offset: String(pageParam) });
      if (query) params.set('query', query);
      if (author && author !== 'all') params.set('author', author);
      if (since && since !== 'all') params.set('since', since);
      if (firstParent) params.set('firstParent', 'true');
      const route = firstParent ? '/graph-history?' : '/history?';
      return api(gitUrl(projectId) + route + params.toString(), {
        signal,
        schema: gitHistorySchema,
      });
    },
    getNextPageParam: (page) => page.nextOffset ?? undefined,
    retry: false,
  });
}
