import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { sessionDeletionPreviewSchema } from '@shared/sessions/session-deletion';
import { api } from '@/api/client';
import { sessionDeletionKeys } from '@/use-query/session-deletions/keys';

export function sessionDeletionPreviewOptions(id?: string) {
  return queryOptions({
    queryKey: sessionDeletionKeys.preview(id),
    queryFn: id
      ? async ({ signal }) =>
          sessionDeletionPreviewSchema.parse(
            await api(`/api/sessions/${encodeURIComponent(id)}/deletion-preview`, {
              signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
            }),
          )
      : skipToken,
    staleTime: 0,
    retry: false,
  });
}

export function useSessionDeletionPreview(id?: string) {
  return useQuery(sessionDeletionPreviewOptions(id));
}
