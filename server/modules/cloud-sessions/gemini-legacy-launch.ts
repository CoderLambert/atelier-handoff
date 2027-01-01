/**
 * @file 保持旧版云端启动接口兼容并以网页证据确认 Gemini 任务发送。
 * @implementation 调用共享提交步骤，区分人工登录、提交前降级和提交后待核对。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { GeminiSubmissionUnconfirmed, sendGeminiAndConfirm } from './gemini-send-confirm.js';
import { geminiFailureReason, openGeminiPage, resolveGeminiPage } from './gemini-submission.js';
import type {
  CloudSessionBrowserDriver,
  LaunchCloudSessionRequest,
  LaunchCloudSessionResult,
} from './types.js';

export async function launchGeminiTask(
  request: LaunchCloudSessionRequest,
  driver: CloudSessionBrowserDriver,
): Promise<LaunchCloudSessionResult> {
  const defaults = {
    branchName: request.branchName,
    providerId: request.provider.id,
    promptText: request.promptText,
  };
  const url = request.entryUrl ?? request.provider.entryUrl;
  const entry = resolveGeminiPage(url);
  if (!entry || entry.sessionUrl) {
    return { ...defaults, status: 'failed', message: '请从受支持的 Gemini 首页新建任务。' };
  }

  let tabId: string | undefined;
  const timeout = AbortSignal.timeout(90_000);
  const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
  try {
    const tab = await openGeminiPage({
      driver,
      url: entry.entryUrl,
      signal,
      activate: request.activate ?? true,
      onTab: (id) => {
        tabId = id;
      },
    });
    const sessionUrl = await sendGeminiAndConfirm(
      {
        ...tab,
        expectedUrl: entry.entryUrl,
        mode: 'task',
        promptText: request.promptText,
        attempts: request.maxInputAttempts,
        pollMs: request.pollIntervalMs,
        beforeClick: (checkpoint) => request.onGeminiSubmitting?.(tab.tabId, checkpoint),
      },
      request.maxSessionUrlAttempts,
    );
    return {
      ...defaults,
      status: 'sent',
      tabId,
      currentUrl: sessionUrl,
      sessionUrl,
      message: '已确认 Gemini 任务消息和原会话。',
    };
  } catch (error) {
    if (error instanceof GeminiSubmissionUnconfirmed) {
      return {
        ...defaults,
        status: 'failed',
        tabId,
        submissionUnconfirmed: true,
        message: 'Gemini 可能已收到消息。请打开原标签核对发送结果。',
      };
    }
    request.signal?.throwIfAborted();
    const reason = geminiFailureReason(error);
    if (reason === 'auth') {
      return {
        ...defaults,
        status: 'needs_human_auth',
        tabId,
        message: '请先在内置浏览器中人工登录 Gemini。',
      };
    }
    return {
      ...defaults,
      status: 'fallback_clipboard',
      tabId,
      message: '无法核验 Gemini 任务模式或安全输入状态，请检查原标签，提示词可复制。',
    };
  }
}
