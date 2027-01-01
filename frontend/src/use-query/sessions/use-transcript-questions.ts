/**
 * @file 提供对话页窗口导航及按需读取的提问目录。
 * @implementation 将读取能力绑定到当前快照，旧端与其它会话无法取得该窗口的导航方法。
 * @updated 2027-01-01T13:27:00+08:00
 */
import { useInfiniteQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/api/client';
import { transcriptQuestionsSchema } from '@shared/sessions/performance/context';
import { isSameTranscriptScope, type TranscriptScope } from '@shared/sessions/performance/identity';
export function useQuestionPages(scope: TranscriptScope | undefined, enabled: boolean) {
  const query = useInfiniteQuery({
    queryKey: ['transcript-questions', scope?.sessionId, scope],
    enabled: !!scope && enabled,
    initialPageParam: 0,
    retry: false,
    gcTime: 15000,
    queryFn: async ({ signal, pageParam }) => {
      if (!scope) throw new Error('Missing transcript scope');
      const params = new URLSearchParams();
      if (scope.projectId) params.set('projectId', scope.projectId);
      if (pageParam) params.set('before', String(pageParam));
      const page = await api(
        '/api/sessions/' + encodeURIComponent(scope.sessionId) + '/transcript/questions?' + params,
        { signal, schema: transcriptQuestionsSchema },
      );
      if (!isSameTranscriptScope(scope, page.scope))
        throw new ApiError('SESSION_TRANSCRIPT_CURSOR_EXPIRED', 410);
      return page;
    },
    getNextPageParam: (last) => last.before ?? undefined,
    maxPages: 64,
  });
  return scope
    ? {
        items:
          query.data?.pages
            .slice()
            .reverse()
            .flatMap((p) => p.items) ?? [],
        hasOlder: query.hasNextPage,
        loadOlder: () => {
          if (!query.isFetching && query.hasNextPage) void query.fetchNextPage();
        },
        isFetching: query.isFetching,
      }
    : undefined;
}
