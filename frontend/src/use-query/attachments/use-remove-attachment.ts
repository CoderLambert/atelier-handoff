/**
 * @file 移除会话附件。
 * @implementation 与上传共享会话级串行作用域，完成后仅刷新所属会话快照。
 * @updated 2026-12-26T01:23:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { attachmentKeys } from './keys';

const removeAttachmentResponseSchema = z.looseObject({ ok: z.boolean() });

export function useRemoveAttachment(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: attachmentKeys.operation(sessionId),
    scope: { id: attachmentKeys.scope(sessionId) },
    mutationFn: (attachmentId: string) =>
      api(
        `/api/sessions/${encodeURIComponent(sessionId)}/attachments/${encodeURIComponent(attachmentId)}`,
        { method: 'DELETE', schema: removeAttachmentResponseSchema },
      ),
    retry: false,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: attachmentKeys.snapshot(sessionId) });
    },
  });
}
