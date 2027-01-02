/**
 * @file 编排单个云端 Web 会话的标签打开、模式切换、语义输入与预填/自动发送流程。
 * @implementation 按实际恢复的任务返回分支与正文，区分原标签失效和其他草稿冲突。失败预填仅复用已绑定的标签。
 * @updated 2027-01-02T14:50:23+08:00
 */
import { observeGemini, geminiFailureReason, submitGeminiPrompt } from './gemini-submission.js';
import { launchGeminiTask } from './gemini-legacy-launch.js';
import { ensureTaskModeActive } from './mode-switcher.js';
import { isOriginAllowed } from './providers.js';
import {
  defaultSleep,
  findFirstRefWithRetries,
  inspectEditablePrompt,
  isStalePageRefError,
  matchesAnyPattern,
  parseOpenTabResult,
  parseSnapshotUrl,
} from './snapshot-parser.js';
import type {
  CloudSessionBrowserDriver,
  LaunchCloudSessionRequest,
  LaunchCloudSessionResult,
} from './types.js';

const DEFAULT_MAX_INPUT_ATTEMPTS = 6;
const DEFAULT_MAX_SESSION_URL_ATTEMPTS = 12;
const DEFAULT_POLL_INTERVAL_MS = 500;

export async function launchCloudSession(
  request: LaunchCloudSessionRequest,
  driver: CloudSessionBrowserDriver,
): Promise<LaunchCloudSessionResult> {
  const {
    branchName,
    promptText,
    provider,
    sessionKind = 'chat',
    mode = 'prefill',
    activate = true,
    maxInputAttempts = DEFAULT_MAX_INPUT_ATTEMPTS,
    maxSessionUrlAttempts = DEFAULT_MAX_SESSION_URL_ATTEMPTS,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    signal,
  } = request;

  if (provider.id === 'gemini-web' && sessionKind === 'task' && mode === 'auto-send') {
    return launchGeminiTask(request, driver);
  }

  const entryUrl = request.entryUrl ?? provider.entryUrl;
  if (!isOriginAllowed(entryUrl, provider.writeOrigins)) {
    return {
      branchName,
      providerId: provider.id,
      status: 'failed',
      currentUrl: entryUrl,
      promptText,
      message: `入口地址 ${entryUrl} 不在 ${provider.displayName} 允许的写操作源白名单内。`,
    };
  }
  const reuse = request.retryTabId;
  if (
    reuse &&
    (provider.id !== 'gemini-web' ||
      sessionKind !== 'task' ||
      mode !== 'prefill' ||
      !request.wavePrefills)
  )
    throw new Error('仅支持重试 Gemini 任务预填。');
  const opened = reuse
    ? undefined
    : await driver.invoke(
        {
          name: 'browser_open_tab',
          args: {
            url: entryUrl,
            waitUntil: 'domcontentloaded',
            activate,
          },
        },
        signal,
      );
  const parsedOpen = opened
    ? parseOpenTabResult(opened.text ?? '')
    : { tabId: reuse, url: entryUrl };
  const tabId = parsedOpen.tabId;
  const landedUrl = parsedOpen.url ?? entryUrl;

  if (!tabId) {
    return {
      branchName,
      providerId: provider.id,
      status: 'failed',
      currentUrl: landedUrl,
      promptText,
      message: '未能获取新建浏览器标签页标识。',
    };
  }

  if (provider.isAuthWallUrl(landedUrl)) {
    return {
      branchName,
      providerId: provider.id,
      status: 'needs_human_auth',
      tabId,
      currentUrl: landedUrl,
      promptText,
      message: `检测到 ${provider.displayName} 登录或验证页，请先在内置浏览器中完成人工接管。`,
    };
  }

  if (provider.id === 'gemini-web' && sessionKind === 'task' && mode === 'prefill') {
    const typedSignal = signal ?? AbortSignal.timeout(request.wavePrefills ? 75_000 : 40_000);
    let firstObservation: Awaited<ReturnType<typeof observeGemini>> | undefined;
    let initiallyBusy = false;
    try {
      firstObservation = await observeGemini({ driver, tabId, signal: typedSignal });
    } catch (error) {
      // Older browser drivers exposed only the generic AX snapshot.
      const reason = geminiFailureReason(error);
      if (request.wavePrefills && reason === 'page_busy') initiallyBusy = true;
      else if (reuse || reason !== 'unsupported_observation') {
        signal?.throwIfAborted();
        return {
          branchName,
          providerId: provider.id,
          tabId,
          promptText,
          status: reason === 'auth' ? 'needs_human_auth' : 'fallback_clipboard',
          message: 'Gemini 网页需要人工核对，提示词可复制。',
        };
      }
    }
    if (firstObservation || initiallyBusy) {
      let assigned = { branchName, promptText };
      try {
        await submitGeminiPrompt({
          driver,
          tabId,
          signal: typedSignal,
          mode: 'task',
          promptText,
          expectedUrl: entryUrl,
          attempts: request.maxInputAttempts,
          pollMs: pollIntervalMs,
          prefillOnly: true,
          waitForPrefillRetry: request.waitForPrefillRetry,
          wavePrefills: request.wavePrefills,
          matchRestoredPrefill(text) {
            const branch = request.selectRestoredPrefill?.(text);
            if (!branch) return false;
            assigned = { branchName: branch, promptText: text };
            return true;
          },
          firstObservation,
          initiallyBusy,
          beforeClick: () => undefined,
        });
        return {
          ...assigned,
          providerId: provider.id,
          tabId,
          currentUrl: landedUrl,
          status: 'prefilled',
          message: '已在 Gemini 任务模式预填提示词，可核对后手动发送。',
        };
      } catch (error) {
        signal?.throwIfAborted();
        const status =
          geminiFailureReason(error) === 'auth' ? 'needs_human_auth' : 'fallback_clipboard';
        return {
          ...assigned,
          providerId: provider.id,
          tabId,
          status,
          message:
            geminiFailureReason(error) === 'tab_detached'
              ? '原预填标签已失效，请在波次中使用预填待确认重新发射。'
              : geminiFailureReason(error) === 'draft_present'
                ? '已有其他草稿，未覆盖，请人工核对。'
                : '请核对 Gemini 网页状态，提示词可复制。',
        };
      }
    }
  }

  let taskModeSwitched = false;
  let prelocatedInput: { ref?: string; line?: string; latestUrl?: string } | undefined;
  const requiresTaskModeSwitch =
    sessionKind === 'task' && Boolean(provider.taskModeFindQueries?.length);
  if (requiresTaskModeSwitch) {
    const taskModeCheck = await ensureTaskModeActive({
      driver,
      tabId,
      provider,
      maxInitialAttempts: maxInputAttempts,
      pollIntervalMs,
      signal,
    });
    taskModeSwitched = taskModeCheck.confirmed;
    prelocatedInput = taskModeCheck.locatedInput;
    if (!taskModeSwitched) {
      const checkedUrl = taskModeCheck.latestUrl ?? landedUrl;
      if (provider.isAuthWallUrl(checkedUrl)) {
        return {
          branchName,
          providerId: provider.id,
          status: 'needs_human_auth',
          tabId,
          currentUrl: checkedUrl,
          promptText,
          message: `页面已跳转至 ${provider.displayName} 登录或验证页，请先人工接管。`,
        };
      }
      const diagSuffix = taskModeCheck.diagnostic ? `（诊断：${taskModeCheck.diagnostic}）` : '';
      return {
        branchName,
        providerId: provider.id,
        status: 'fallback_clipboard',
        tabId,
        currentUrl: checkedUrl,
        sessionUrl: provider.extractSessionUrl(checkedUrl),
        promptText,
        message: `未能在 ${provider.displayName} 确认切换到「任务」模式（当前可能仍处于「对话」模式），已中止注入与发送以防误入对话模式，请手动切至「任务」模式后粘贴或重试。${diagSuffix}`,
      };
    }
  }

  const located = prelocatedInput?.ref
    ? prelocatedInput
    : await findFirstRefWithRetries(
        driver,
        tabId,
        provider.inputFindQueries,
        maxInputAttempts,
        pollIntervalMs,
        signal,
      );
  const currentUrl = located.latestUrl ?? landedUrl;

  if (provider.isAuthWallUrl(currentUrl)) {
    return {
      branchName,
      providerId: provider.id,
      status: 'needs_human_auth',
      tabId,
      currentUrl,
      promptText,
      message: `页面已跳转至 ${provider.displayName} 登录或验证页，请先人工接管。`,
    };
  }

  if (requiresTaskModeSwitch && matchesAnyPattern(located.line, provider.chatModeInputPatterns)) {
    return {
      branchName,
      providerId: provider.id,
      status: 'fallback_clipboard',
      tabId,
      currentUrl,
      sessionUrl: provider.extractSessionUrl(currentUrl),
      promptText,
      message: `检测到 ${provider.displayName} 输入框仍处于「对话」模式，已中止注入与发送，请手动切至「任务」模式后粘贴或重试。`,
    };
  }

  if (!located.ref) {
    return {
      branchName,
      providerId: provider.id,
      status: 'fallback_clipboard',
      tabId,
      currentUrl,
      promptText,
      message: `未定位到 ${provider.displayName} 输入框（可能前端改版或加载缓慢），已保留 Prompt 供剪贴板粘贴降级。`,
    };
  }

  const inspection = await inspectEditablePrompt(driver, tabId, located.ref, promptText, signal);
  let urlAfterType = currentUrl;
  if (inspection.state !== 'already_present') {
    let targetRef = inspection.refreshedRef ?? located.ref;
    const typeWithRef = (ref: string) =>
      driver.invoke(
        {
          name: 'browser_type',
          tabId,
          args: {
            target: ref,
            text: promptText,
            clear: inspection.state === 'has_other_text',
            submit: false,
          },
        },
        signal,
      );
    let typed: { text?: string; png?: string };
    try {
      typed = await typeWithRef(targetRef);
    } catch (error) {
      if (!isStalePageRefError(error)) throw error;
      const relocated = await findFirstRefWithRetries(
        driver,
        tabId,
        provider.inputFindQueries,
        2,
        pollIntervalMs,
        signal,
      );
      if (!relocated.ref) throw error;
      targetRef = relocated.ref;
      typed = await typeWithRef(targetRef);
    }
    urlAfterType = parseSnapshotUrl(typed.text ?? '') ?? currentUrl;
  }

  if (mode === 'prefill') {
    return {
      branchName,
      providerId: provider.id,
      status: 'prefilled',
      tabId,
      currentUrl: urlAfterType,
      sessionUrl: provider.extractSessionUrl(urlAfterType),
      promptText,
      message: `已在 ${provider.displayName}${taskModeSwitched ? '（已切至任务模式）' : ''}新标签预填任务 Prompt，确认模型与上下文后即可发送。`,
    };
  }

  // Give SPA frameworks a brief tick to enable the send button after Input.insertText.
  await defaultSleep(Math.min(pollIntervalMs, 250), signal);

  const sendButton = await findFirstRefWithRetries(
    driver,
    tabId,
    provider.sendButtonFindQueries,
    3,
    pollIntervalMs,
    signal,
  );
  let postSubmitUrl = sendButton.latestUrl ?? urlAfterType;
  let submitMethod: 'button' | 'enter' = 'button';

  if (sendButton.ref) {
    const clicked = await driver.invoke(
      {
        name: 'browser_click',
        tabId,
        args: { target: sendButton.ref },
      },
      signal,
    );
    postSubmitUrl = parseSnapshotUrl(clicked.text ?? '') ?? postSubmitUrl;
  } else if (provider.submitViaEnterFallback) {
    submitMethod = 'enter';
    const refocused = await findFirstRefWithRetries(
      driver,
      tabId,
      provider.inputFindQueries,
      1,
      pollIntervalMs,
      signal,
    );
    if (refocused.ref) {
      const submitted = await driver.invoke(
        {
          name: 'browser_type',
          tabId,
          args: {
            target: refocused.ref,
            text: '',
            clear: false,
            submit: true,
          },
        },
        signal,
      );
      postSubmitUrl = parseSnapshotUrl(submitted.text ?? '') ?? postSubmitUrl;
    } else {
      const pressed = await driver.invoke(
        {
          name: 'browser_press_key',
          tabId,
          args: { key: 'Enter' },
        },
        signal,
      );
      postSubmitUrl = parseSnapshotUrl(pressed.text ?? '') ?? postSubmitUrl;
    }
  } else {
    return {
      branchName,
      providerId: provider.id,
      status: 'prefilled',
      tabId,
      currentUrl: urlAfterType,
      promptText,
      message: '已预填 Prompt，但未找到发送按钮，请手动点击发送。',
    };
  }

  let sessionUrl = provider.extractSessionUrl(postSubmitUrl);
  for (let attempt = 0; !sessionUrl && attempt < maxSessionUrlAttempts; attempt += 1) {
    await defaultSleep(pollIntervalMs, signal);
    const snap = await driver.invoke(
      {
        name: 'browser_snapshot',
        tabId,
        args: { find: { role: 'textbox', editable: true } },
      },
      signal,
    );
    const nextUrl = parseSnapshotUrl(snap.text ?? '');
    if (nextUrl) {
      postSubmitUrl = nextUrl;
      sessionUrl = provider.extractSessionUrl(nextUrl);
    }
  }

  return {
    branchName,
    providerId: provider.id,
    status: 'sent',
    tabId,
    currentUrl: postSubmitUrl,
    sessionUrl,
    promptText,
    message: sessionUrl
      ? `已通过${submitMethod === 'button' ? '点击发送按钮' : '回车键'}发送${taskModeSwitched ? '（任务模式）' : ''}并回绑会话地址：${sessionUrl}`
      : `已尝试通过${submitMethod === 'button' ? '点击发送按钮' : '回车键'}发送到 ${provider.displayName}${taskModeSwitched ? '（已切至任务模式）' : ''}，会话地址尚未变更（可切换标签确认）。`,
  };
}
