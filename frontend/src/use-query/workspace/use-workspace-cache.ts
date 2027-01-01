/**
 * @file 提供工作区级会话与项目查询缓存协调动作。
 * @implementation 封装会话快照重验、移除、拉取及项目 Git 与引导缓存失效，使页面层不直接操作 QueryClient。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Bootstrap } from '@/api/types';
import { keys } from './keys';
import { gitKeys } from '@/use-query/git/keys';
import { sessionSnapshotOptions } from '@/use-query/sessions/use-session-snapshot';

export function useWorkspaceCache() {
  const client = useQueryClient();
  return useMemo(
    () => ({
      getSessions() {
        return client.getQueryData<Bootstrap>(keys.bootstrap)?.sessions ?? [];
      },
      async revalidateSession(id: string) {
        void client.invalidateQueries({ queryKey: keys.sessions });
        void client.invalidateQueries({ queryKey: keys.runs });
        await client.invalidateQueries({ queryKey: keys.snapshot(id) });
      },
      invalidateSessionLists() {
        void client.invalidateQueries({ queryKey: keys.bootstrap });
        void client.invalidateQueries({ queryKey: keys.sessions });
      },
      invalidateBootstrap() {
        return client.invalidateQueries({ queryKey: keys.bootstrap });
      },
      invalidateProjectGit(projectId: string) {
        void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
      },
      fetchSessionSnapshot(id: string, fresh = false) {
        return client.fetchQuery({ ...sessionSnapshotOptions(id), ...(fresh && { staleTime: 0 }) });
      },
    }),
    [client],
  );
}
