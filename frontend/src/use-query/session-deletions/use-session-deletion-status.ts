import { queryOptions, useQueries } from '@tanstack/react-query';
import { sessionDeletionStatusSchema } from '@shared/sessions/session-deletion';
import { api, ApiError } from '@/api/client';
import { sessionDeletionKeys } from './keys';

export function sessionDeletionStatusOptions(operationId: string) {
  return queryOptions({
    queryKey: sessionDeletionKeys.status(operationId),
    queryFn: async ({ signal }) =>
      sessionDeletionStatusSchema.parse(
        await api(`/api/session-deletions/${encodeURIComponent(operationId)}`, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        }),
      ),
    staleTime: ({ state }) => (state.data?.state === 'completed' ? Infinity : 0),
    retry: false,
    refetchInterval: ({ state }) => {
      if (
        state.data?.state === 'completed' ||
        (state.error instanceof ApiError && state.error.status === 404)
      )
        return false;
      return state.data?.state === 'pending' && !state.error ? 1500 : 5000;
    },
  });
}

export function useSessionDeletionStatuses(operationIds: readonly string[]) {
  return useQueries({ queries: operationIds.map(sessionDeletionStatusOptions) });
}
