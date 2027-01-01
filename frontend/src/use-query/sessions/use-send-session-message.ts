/**
 * @file 提供会话消息发送操作。
 * @implementation 携带本轮记忆策略、点名引用与幂等键提交，收到回执后刷新快照和窗口资料。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SubagentBindings } from '@shared/subagents/schema';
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
  subagentSelections?: SubagentBindings;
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
