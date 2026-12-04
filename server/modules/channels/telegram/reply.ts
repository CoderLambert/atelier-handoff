/**
 * @file 按运行读取 Telegram 回复与运行时状态。
 * @implementation 只返回终态上与原始 Telegram 输入绑定的正文，不读取会话历史或推断回复归属。
 * @updated 2026-11-30T00:00:00+08:00
 */
import { activeStatuses, type RunStatus } from '../../../../shared/types.js';
import type { Store } from '../../../store.js';

export interface TelegramReply {
  status: RunStatus;
  reason: string | null;
  text: string;
  /** False for active, legacy, interrupted before capture was saved, or unverified text. */
  textKnown: boolean;
}

/**
 * Internal projection, not a delivery authorization. Callers must validate the binding, route
 * revision and run association before exposing the result. Treat reason as runtime diagnostics,
 * not as approved reply text. Missing/non-channel runs return null; storage errors propagate.
 * While active or attribution is unknown, text is empty and must not be sent. Known empty text
 * (textKnown: true) is distinct from unknown. No SSE or session history is required.
 */
export function readTelegramReply(store: Store, runId: string): TelegramReply | null {
  return store.readTransaction(() => {
    const documents = store.repos.documents;
    const run = documents.findTelegramRun(runId);
    if (!run) return null;
    const { status, reason, telegramReply } = run;
    if (
      !activeStatuses.includes(status) &&
      telegramReply &&
      documents.hasTelegramReplyInput(run.sessionId, run.id, telegramReply.inputMessageId)
    )
      return { status, reason, text: telegramReply.text, textKnown: true };
    return { status, reason, text: '', textKnown: false };
  });
}
