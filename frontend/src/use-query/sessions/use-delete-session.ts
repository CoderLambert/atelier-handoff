import { mutationOptions, useMutation } from '@tanstack/react-query';
import {
  sessionDeletionConfirmSchema,
  sessionDeletionStatusSchema,
} from '@shared/sessions/session-deletion';
import { api } from '@/api/client';

export function deleteSessionOptions() {
  return mutationOptions({
    retry: false,
    mutationFn: async ({ id, version }: { id: string; version: string }) =>
      sessionDeletionStatusSchema.parse(
        await api(`/api/sessions/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          signal: AbortSignal.timeout(15_000),
          body: sessionDeletionConfirmSchema.parse({ version }),
        }),
      ),
  });
}

export function useDeleteSession() {
  return useMutation(deleteSessionOptions());
}
