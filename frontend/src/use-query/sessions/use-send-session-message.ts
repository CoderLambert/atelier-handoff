/**
 * @file 提供会话消息发送操作。
 * @implementation 提交已组合的正文及幂等键，接收新运行或排队回执并使发起会话的快照失效。
 * @updated 2026-12-14T06:52:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Draft, SendSessionMessageResult } from '@shared/types';
import { api } from '@/api/client';
import { sendSessionMessageResultSchema } from '@/api/session-schemas';
import { sessionKeys } from './keys';

export type SessionMessageBody = Omit<Draft, 'messageQuotes' | 'composerReferences'> & {
  idempotencyKey: string;
  slashSelectionId?: string;
  approvalMode?: Draft['approvalMode'];
  maxSearchChargeFen?: number;
};
export interface SendSessionMessageInput {
  sessionId: string;
  body: SessionMessageBody;
}
export type SendSessionMessage = (
  input: SendSessionMessageInput,
) => Promise<SendSessionMessageResult>;

export const sendSessionMessage: SendSessionMessage = ({ sessionId, body }) =>
  api(`/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'POST',
    body,
    schema: sendSessionMessageResultSchema,
  });

export function useSendSessionMessage() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: sessionKeys.sendMessage,
    mutationFn: sendSessionMessage,
    retry: false,
    onSuccess: (_result, { sessionId }) => {
      void client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId), exact: true });
    },
  });
}
