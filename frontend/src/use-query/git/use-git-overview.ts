/**
 * @file 查询项目 Git 看板的分支与工作树。
 * @implementation 按项目隔离取消信号和读取结果，并在非 Git 项目上停止轮询。
 * @updated 2026-12-22T12:15:00-08:00
 */
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ApiError, api } from '@/api/client';
import { gitOverviewSchema, type GitOverview } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

function overviewOptions(projectId: string) {
  return queryOptions({
    queryKey: gitKeys.overview(projectId),
    queryFn: ({ signal }) => api(gitUrl(projectId), { signal, schema: gitOverviewSchema }),
    retry: false,
  });
}

export function useProjectGitBranch(projectId: string, enabled: boolean) {
  const select = useCallback(
    ({ worktrees }: GitOverview) => {
      const checkout = worktrees.find(({ id, state }) => id === projectId && state === 'ready');
      // A null branch with a valid HEAD means the checkout is detached.
      return checkout?.branch ?? (checkout?.head ? null : undefined);
    },
    [projectId],
  );
  const { data, isError } = useQuery({
    ...overviewOptions(projectId),
    enabled,
    select,
    // The Git panel may be closed when a checkout changes outside Atelier.
    refetchInterval: ({ state: { data: raw, error } }) =>
      raw?.isRepository === false ||
      (error instanceof ApiError && error.code === 'GIT_NOT_REPOSITORY')
        ? false
        : 15_000,
  });
  return enabled && !isError ? data : undefined;
}

export function useGitOverview(projectId: string) {
  const client = useQueryClient();
  const overview = useQuery(overviewOptions(projectId));
  return {
    overview,
    refresh: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: gitKeys.live(projectId) }),
        client.invalidateQueries({ queryKey: [...gitKeys.project(projectId), 'history'] }),
      ]),
  };
}
