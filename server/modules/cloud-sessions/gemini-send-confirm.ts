/**
 * @file 为旧云端启动与分支追问提供一次提交、有限只读核对。
 * @implementation 派发后保留检查点，调用方可明确处理发送结果不明。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { sleepAbortable } from '#shared/utils/async.js';
import {
  checkGeminiSubmission,
  geminiFailureReason,
  GeminiTurnError,
  observeGemini,
  submitGeminiPrompt,
} from './gemini-submission.js';
import type { GeminiSubmissionCheckpoint } from './types.js';

type SubmissionOptions = Parameters<typeof submitGeminiPrompt>[0];

export class GeminiSubmissionUnconfirmed extends Error {
  constructor(
    readonly checkpoint: GeminiSubmissionCheckpoint,
    readonly reason: string,
  ) {
    super('Gemini 可能已收到上一条消息，请核对原会话。');
  }
}

export async function confirmGeminiSubmission(
  options: Pick<SubmissionOptions, 'driver' | 'tabId' | 'signal'>,
  checkpoint: GeminiSubmissionCheckpoint,
  attempts = 80,
  pollMs = 500,
): Promise<string> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleepAbortable(pollMs, options.signal);
    const observed = await observeGemini(options);
    const verdict = checkGeminiSubmission(observed, checkpoint);
    if (verdict.sessionUrl) return verdict.sessionUrl;
    if (observed.blocked !== 'none') throw new GeminiTurnError(observed.blocked);
  }
  throw new GeminiTurnError('submission_unconfirmed');
}

export async function sendGeminiAndConfirm(
  options: SubmissionOptions,
  confirmAttempts?: number,
): Promise<string> {
  let pending: GeminiSubmissionCheckpoint | undefined;
  try {
    const reason = await submitGeminiPrompt({
      ...options,
      beforeClick(checkpoint) {
        options.beforeClick(checkpoint);
        pending = checkpoint;
      },
    });
    if (!pending) throw new GeminiTurnError('submission_unconfirmed');
    if (reason === 'human_controlled') throw new GeminiTurnError(reason);
    return await confirmGeminiSubmission(options, pending, confirmAttempts, options.pollMs);
  } catch (error) {
    if (pending) throw new GeminiSubmissionUnconfirmed(pending, geminiFailureReason(error));
    throw error;
  }
}
