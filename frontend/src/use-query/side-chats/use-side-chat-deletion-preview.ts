/**
 * @file 查询侧边子对话删除前的影响范围预览。
 * @implementation 结合父会话与子对话 ID 请求删除预览并校验返回契约。
 * @updated 2026-12-04T04:08:00-06:00
 */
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
