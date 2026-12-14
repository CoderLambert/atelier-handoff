/**
 * @file 创建项目会话。
 * @implementation 首次发送携带草稿 UUID，允许在创建响应丢失时复用同一记录。
 * @updated 2026-12-14T06:52:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sessionResponseSchema } from '@/api/session-schemas';

export function useCreateSession() {
  return useMutation({
    mutationFn: (body: { projectId?: string | null; draftId?: string }) =>
      api('/api/sessions', { method: 'POST', body, schema: sessionResponseSchema }),
    retry: false,
  });
}
