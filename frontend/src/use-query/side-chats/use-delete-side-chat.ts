/**
 * @file 封装侧边子对话删除确认与提交变更 Hook。
 * @implementation 向侧边子对话端点提交删除确认并按统一删除状态 Schema 解析回执。
 * @updated 2026-12-04T04:08:00-06:00
 */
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
