/**
 * @file 封装会话删除确认与提交变更 Hook。
 * @implementation 按契约校验删除确认参数与状态回执，关闭自动重试以避免重复提交。
 * @updated 2026-12-04T04:08:00-06:00
 */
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
