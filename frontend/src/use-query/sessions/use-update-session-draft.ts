/**
 * @file 提供会话草稿更新操作。
 * @implementation 向会话接口提交草稿，并暴露对应的 mutation。
 * @updated 2026-12-26T01:23:00-06:00
 */
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import type { Draft } from '@shared/types';
import { api } from '@/api/client';
import { sessionKeys } from './keys';

const updateSessionDraftResponseSchema = z.looseObject({});

interface UpdateSessionDraftInput {
  sessionId: string;
  draft: Draft;
}
export async function updateSessionDraft({ sessionId, draft }: UpdateSessionDraftInput) {
  await api(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    body: { draft },
    schema: updateSessionDraftResponseSchema,
  });
}

export function useUpdateSessionDraft() {
  return useMutation({
    mutationKey: sessionKeys.updateDraft,
    mutationFn: updateSessionDraft,
    retry: false,
  });
}
