/**
 * @file 处理会话删除后的工作台路由回退导航 Hook。
 * @implementation 删除当前会话后基于工作台状态选择同项目替代会话或安全回退路径。
 * @updated 2026-12-03T23:32:00-06:00
 */
import { useEffectEvent, useLayoutEffect } from 'react';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { workspaceSessionId } from '@shared/workspace/workspace-location';
import { selectSessionAfterDelete } from '@/app/workspace/state';
import { observeSessionDeletion } from '../acceptance';

export function useSessionDeletionNavigation({
  getCurrentPath,
  replaceSession,
  closeTarget,
}: {
  getCurrentPath: () => string;
  replaceSession: (id?: string) => void;
  closeTarget: (ids: readonly string[]) => void;
}) {
  const cache = useWorkspaceCache();
  const handleAccepted = useEffectEvent((ids: readonly string[], parentId?: string) => {
    closeTarget(ids);
    const current = workspaceSessionId(getCurrentPath());
    if (!current || !ids.includes(current)) return;
    const sessions = cache.getSessions();
    const remaining = sessions.filter(({ id }) => !ids.includes(id));
    const target = sessions.find(({ id }) => id === current);
    const next =
      parentId && remaining.some(({ id }) => id === parentId)
        ? parentId
        : target
          ? selectSessionAfterDelete(remaining, target)
          : remaining[0]?.id;
    replaceSession(next);
  });

  useLayoutEffect(
    () => observeSessionDeletion((ids, parentId) => handleAccepted(ids, parentId)),
    [],
  );
}
