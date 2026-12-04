import { mutationOptions, useMutation } from '@tanstack/react-query';
import {
  sessionDeletionConfirmSchema,
  sessionDeletionStatusSchema,
} from '@shared/sessions/session-deletion';
import { api } from '@/api/client';
import { sideChatUrl } from './keys';

export function deleteSideChatOptions() {
  return mutationOptions({
    retry: false,
    mutationFn: async ({
      parentId,
      childId,
      version,
    }: {
      parentId: string;
      childId: string;
      version: string;
    }) =>
      sessionDeletionStatusSchema.parse(
        await api(sideChatUrl(parentId, childId), {
          method: 'DELETE',
          signal: AbortSignal.timeout(15_000),
          body: sessionDeletionConfirmSchema.parse({ version }),
        }),
      ),
  });
}

export function useDeleteSideChat() {
  return useMutation(deleteSideChatOptions());
}
