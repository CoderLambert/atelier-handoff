/**
 * @file 发送新会话的第一条消息。
 * @implementation 创建时提交独立的会话级记忆选择，未确认或冲突时不上传附件、不发送首条消息。
 * @updated 2027-01-01T01:07:00+08:00
 */
import { useCallback } from 'react';
import { getTranslator } from '@/i18n';
import { ApiError } from '@/api/client';
import { useUploadAttachment } from '@/use-query/attachments/use-upload-attachment';
import { useCreateSession } from '@/use-query/sessions/use-create-session';
import {
  useSendSessionMessage,
  type SendSessionMessage,
} from '@/use-query/sessions/use-send-session-message';
import { stagedAttachment } from '../staged-attachments';

export function useStartDraftSession(projectId: string | null, draftId: string) {
  const { mutateAsync: create } = useCreateSession();
  const { mutateAsync: upload } = useUploadAttachment(draftId);
  const { mutateAsync: send } = useSendSessionMessage();
  return useCallback<SendSessionMessage>(
    async ({ sessionId: localId, body, disableSessionMemory }) => {
      const attachments =
        projectId === null
          ? []
          : body.attachmentIds.map((id) => {
              const entry = stagedAttachment(localId, id);
              if (!entry) throw new Error(getTranslator('chat')('attachment.uploadFailed'));
              return entry;
            });
      const { session } = await create({
        projectId,
        draftId,
        ...(disableSessionMemory ? { memoryDisabled: true } : {}),
      }).catch((error: unknown) => {
        if (error instanceof ApiError && error.code === 'IDEMPOTENCY_CONFLICT')
          throw new ApiError(
            getTranslator('chat')('composer.memoryStartConflict'),
            409,
            'MEMORY_START_CONFLICT',
          );
        throw error;
      });
      if (disableSessionMemory && !session.memoryDisabled)
        throw new ApiError(
          getTranslator('chat')('composer.memoryUnavailable'),
          409,
          'MEMORY_START_UNAVAILABLE',
        );
      const attachmentIds: string[] = [];
      for (const entry of attachments) {
        entry.uploadedId ??= (await upload(entry.file)).id;
        attachmentIds.push(entry.uploadedId);
      }
      return send({
        sessionId: session.id,
        body:
          projectId === null
            ? {
                ...body,
                mode: 'readonly',
                contextPaths: [],
                attachmentIds: [],
                extensionSelections: undefined,
                slashSelectionId: undefined,
                approvalMode: undefined,
                maxSearchChargeFen: undefined,
                executionPreference: 'project-v1',
              }
            : { ...body, attachmentIds },
      });
    },
    [create, draftId, projectId, send, upload],
  );
}
