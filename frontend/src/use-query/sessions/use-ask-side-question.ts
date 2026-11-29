/**
 * @file 发起独立且可取消的旁问。
 * @implementation 校验回复，不写入会话快照，也不离线排队或重试。
 * @updated 2026-11-29T16:25:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { sideAnswerSchema } from '@shared/session-commands';
import { api } from '@/api/client';
import { sessionKeys } from './keys';

export function useAskSideQuestion(sessionId: string) {
  return useMutation({
    mutationKey: sessionKeys.askSideQuestion(sessionId),
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ question, signal }: { question: string; signal: AbortSignal }) =>
      sideAnswerSchema.parse(
        await api(`/api/sessions/${encodeURIComponent(sessionId)}/commands/btw`, {
          method: 'POST',
          body: { question },
          signal,
        }),
      ),
  });
}
