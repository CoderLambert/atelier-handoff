import { useMutation } from '@tanstack/react-query';
import type { Session } from '@shared/types';
import { api } from '@/api/client';
import { sessionResponseSchema } from '@/api/session-schemas';

export function useUpdateSession() {
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: Pick<Session, 'id'> & Partial<Pick<Session, 'title' | 'status'>>) =>
      api(`/api/sessions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body,
        schema: sessionResponseSchema,
      }),
  });
}
