/**
 * @file 保存分支 Gemini 提交的进程内核对依据并管理等待解除的线程锁。
 * @implementation 分支绑定只持久化待核对标志，核对仅使用原标签或原会话。
 * @updated 2027-01-01T22:00:00+08:00
 */
import {
  confirmGeminiSubmission,
  geminiFailureReason,
  openGeminiPage,
  type CloudSessionBrowserDriver,
  type GeminiSubmissionCheckpoint,
} from '#server/modules/cloud-sessions/index.js';

interface PendingGeminiSubmission {
  readonly checkpoint: GeminiSubmissionCheckpoint;
  readonly unlock?: () => void;
  recheckable: boolean;
  checking?: boolean;
}

const pending = new Map<string, PendingGeminiSubmission>();

export function registerBranchGeminiSubmission(
  taskId: string,
  checkpoint: GeminiSubmissionCheckpoint,
  unlock?: () => void,
): void {
  pending.set(taskId, { checkpoint, unlock, recheckable: false });
}

export function allowBranchGeminiRecheck(taskId: string): void {
  const entry = pending.get(taskId);
  if (entry) entry.recheckable = true;
}

export function clearBranchGeminiSubmission(taskId: string): void {
  pending.get(taskId)?.unlock?.();
  pending.delete(taskId);
}

export async function recheckBranchGeminiSubmission(options: {
  taskId: string;
  tabId: string;
  sessionUrl?: string;
  driver: CloudSessionBrowserDriver;
  signal: AbortSignal;
}): Promise<{ tabId: string; sessionUrl: string } | undefined> {
  const entry = pending.get(options.taskId);
  if (!entry?.recheckable || entry.checking) return undefined;
  entry.checking = true;

  try {
    try {
      const sessionUrl = await confirmGeminiSubmission(options, entry.checkpoint, 1);
      return { tabId: options.tabId, sessionUrl };
    } catch (error) {
      if (!options.sessionUrl || geminiFailureReason(error) !== 'tab_detached') throw error;
    }

    const tab = await openGeminiPage({
      driver: options.driver,
      url: options.sessionUrl,
      activate: false,
      signal: options.signal,
      onTab: () => undefined,
    });
    const sessionUrl = await confirmGeminiSubmission(tab, entry.checkpoint, 1);
    return { tabId: tab.tabId, sessionUrl };
  } finally {
    entry.checking = false;
  }
}
