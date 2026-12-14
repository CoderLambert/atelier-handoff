import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';

const workspaceLocationResponseSchema = z.object({ path: z.string() });

export function useRememberWorkspaceLocation() {
  return useMutation({
    scope: { id: 'workspace-location' },
    mutationFn: (path: string) =>
      api('/api/settings/workspace-location', {
        method: 'PATCH',
        body: { path },
        schema: workspaceLocationResponseSchema,
      }),
  }).mutate;
}
