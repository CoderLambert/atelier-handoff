/**
 * @file 创建项目会话。
 * @implementation 首次发送携带草稿 UUID 和可选的会话自动记忆停用标志，允许在创建响应丢失时复用同一记录。
 * @updated 2027-01-01T01:04:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sessionResponseSchema } from '@/api/session-schemas';

export function useCreateSession() {
  return useMutation({
    mutationFn: (body: { projectId?: string | null; draftId?: string; memoryDisabled?: true }) =>
      api('/api/sessions', { method: 'POST', body, schema: sessionResponseSchema }),
    retry: false,
  });
}
