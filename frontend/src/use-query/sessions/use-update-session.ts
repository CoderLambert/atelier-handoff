/**
 * @file 封装更新会话标题与状态的前端 Mutation Hook。
 * @implementation 通过 PATCH /api/sessions/:id 提交变更，并使用 sessionResponseSchema 校验服务端返回。
 * @updated 2026-12-14T21:05:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import type { Session } from '@shared/types';
import { api } from '@/api/client';
import { sessionResponseSchema } from '@/api/session-schemas';

export function useUpdateSession() {
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: Pick<Session, 'id'> & Partial<Pick<Session, 'title' | 'status'>>) =>
      api(`/api/sessions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body,
        schema: sessionResponseSchema,
      }),
  });
}
