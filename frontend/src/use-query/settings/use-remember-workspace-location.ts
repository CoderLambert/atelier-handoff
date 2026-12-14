import { useMutation } from '@tanstack/react-query';
import { apiLegacy } from '@/api/client';

export function useRememberWorkspaceLocation() {
  return useMutation({
    scope: { id: 'workspace-location' },
    mutationFn: (path: string) =>
      apiLegacy<{ path: string }>('/api/settings/workspace-location', {
        method: 'PATCH',
        body: { path },
      }),
  }).mutate;
}
