import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { sessionDeletionPreviewSchema } from '@shared/sessions/session-deletion';
import { api } from '@/api/client';
import { sessionDeletionKeys } from '@/use-query/session-deletions/keys';
import { sideChatUrl } from './keys';

export function sideChatDeletionPreviewOptions(parentId?: string, childId?: string) {
  return queryOptions({
    queryKey: sessionDeletionKeys.preview(childId, parentId),
    queryFn:
      parentId && childId
        ? async ({ signal }) =>
            sessionDeletionPreviewSchema.parse(
              await api(`${sideChatUrl(parentId, childId)}/deletion-preview`, {
                signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
              }),
            )
        : skipToken,
    staleTime: 0,
    retry: false,
  });
}

export function useSideChatDeletionPreview(parentId?: string, childId?: string) {
  return useQuery(sideChatDeletionPreviewOptions(parentId, childId));
}
