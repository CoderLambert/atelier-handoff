/**
 * @file 提供会话消息发送操作。
 * @implementation 通过请求正文提交本轮自动记忆策略与幂等键，单独传递仅新建会话使用的停用意图。写后同步失效完整快照及当前会话的窗口资料。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Draft, SendSessionMessageResult } from '@shared/types';
import { api } from '@/api/client';
import { sendSessionMessageResultSchema } from '@/api/session-schemas';
import { sessionKeys } from './keys';

export type SessionMessageBody = Omit<
  Draft,
  'messageQuotes' | 'composerReferences' | 'memoryPause'
> & {
  idempotencyKey: string;
  memoryDisabled?: true;
  slashSelectionId?: string;
  approvalMode?: Draft['approvalMode'];
  maxSearchChargeFen?: number;
};
export interface SendSessionMessageInput {
  sessionId: string;
  disableSessionMemory?: true;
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
      void client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId) });
    },
  });
}
