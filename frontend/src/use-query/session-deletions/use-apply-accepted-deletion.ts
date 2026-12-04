/**
 * @file 提供已受理会话删除回执的缓存同步 Hook。
 * @implementation 封装 applyAcceptedDeletion，在收到删除回执后清理关联查询缓存。
 * @updated 2026-12-04T04:08:00-06:00
 */
import { useQueryClient } from '@tanstack/react-query';
import type { SessionDeletionStatus } from '@shared/sessions/session-deletion';
import { applyAcceptedDeletion } from './apply-accepted-deletion';

export function useApplyAcceptedDeletion() {
  const client = useQueryClient();
  return (receipt: SessionDeletionStatus, parentId?: string) =>
    applyAcceptedDeletion(client, receipt.sessionIds, parentId, receipt);
}
