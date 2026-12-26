/**
 * @file 编排云端 Web 会话的一键打开、语义注入、预填/自动发送及批量错峰启动。
 * @implementation 复用桌面内置浏览器多标签与 CDP 无障碍快照协议；遇登录墙停止等待人工接管，遇前端改版定位失败则降级返回剪贴板兜底状态。
 * @updated 2026-12-25T18:42:00-08:00
 */
import type { DesktopBrowserToolName } from '#shared/desktop/browser.js';
import { isOriginAllowed, type CloudSessionProvider } from './providers.js';

export type CloudSessionLaunchMode = 'prefill' | 'auto-send';
export type CloudSessionKind = 'task' | 'chat';

export type CloudSessionLaunchStatus =
  'prefilled' | 'sent' | 'needs_human_auth' | 'fallback_clipboard' | 'failed';

export interface CloudSessionDriverCall {
  readonly name: DesktopBrowserToolName;
  readonly tabId?: string;
  readonly args: Record<string, unknown>;
}

export interface CloudSessionBrowserDriver {
  invoke(
    call: CloudSessionDriverCall,
    signal?: AbortSignal,
  ): Promise<{ text?: string; png?: string }>;
}

export interface LaunchCloudSessionRequest {
  readonly branchName: string;
  readonly promptText: string;
  readonly provider: CloudSessionProvider;
  readonly entryUrl?: string;
  readonly sessionKind?: CloudSessionKind;
  readonly mode?: CloudSessionLaunchMode;
  readonly activate?: boolean;
  readonly maxInputAttempts?: number;
  readonly maxSessionUrlAttempts?: number;
  readonly pollIntervalMs?: number;
  readonly signal?: AbortSignal;
}

export interface LaunchCloudSessionResult {
  readonly branchName: string;
  readonly providerId: string;
  readonly status: CloudSessionLaunchStatus;
  readonly tabId?: string;
  readonly currentUrl?: string;
  readonly sessionUrl?: string;
  readonly promptText: string;
  readonly message: string;
}

export interface LaunchCloudSessionBatchOptions {
  readonly staggerMs?: number;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly signal?: AbortSignal;
}

const DEFAULT_MAX_INPUT_ATTEMPTS = 6;
const DEFAULT_MAX_SESSION_URL_ATTEMPTS = 12;
const DEFAULT_POLL_INTERVAL_MS = 500;
const DEFAULT_STAGGER_MS = 2_000;

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('操作已取消'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('操作已取消'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function parseOpenTabResult(text: string): {
  tabId?: string;
  url?: string;
  title?: string;
} {
  const tabIdMatch = /^tabId:\s*([0-9a-f-]{36})\s*$/im.exec(text);
  const urlMatch = /^(?:已打开|当前地址：|url:)\s*(https?:\/\/\S+)/im.exec(text);
  const titleMatch = /^(?:页面标题：|title:)\s*(.*)$/im.exec(text);
  return {
    tabId: tabIdMatch?.[1],
    url: urlMatch?.[1],
    title: titleMatch?.[1]?.trim(),
  };
}

export function parseSnapshotUrl(text: string): string | undefined {
  const match = /^(?:url:|当前地址：|已打开)\s*(https?:\/\/\S+)/im.exec(text);
  return match?.[1];
}

export type EditablePromptState = 'already_present' | 'empty' | 'has_other_text';

export interface EditablePromptInspection {
  readonly state: EditablePromptState;
  readonly refreshedRef?: string;
}

export function isStalePageRefError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('该页面引用已失效');
}

const PROMPT_FINGERPRINT_LEN = 160;

function normalizePromptText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function extractEditableSubtreeText(snapshotText: string): string {
  const parts: string[] = [];
  for (const line of snapshotText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('url:') || trimmed.startsWith('title:')) continue;
    const valueMatch = /\bvalue=("(?:[^"\\]|\\.)*")/.exec(trimmed);
    if (valueMatch?.[1]) {
      try {
        const parsed = JSON.parse(valueMatch[1]) as unknown;
        if (typeof parsed === 'string' && parsed.trim()) parts.push(parsed);
      } catch {
        /* ignore malformed quoted value */
      }
    }
    const textMatch = /^-\s+text\s+("(?:[^"\\]|\\.)*")/.exec(trimmed);
    if (textMatch?.[1]) {
      try {
        const parsed = JSON.parse(textMatch[1]) as unknown;
        if (typeof parsed === 'string' && parsed.trim()) parts.push(parsed);
      } catch {
        /* ignore malformed quoted text */
      }
    }
  }
  return normalizePromptText(parts.join(' '));
}

export async function inspectEditablePrompt(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  inputRef: string,
  promptText: string,
  signal?: AbortSignal,
): Promise<EditablePromptInspection> {
  try {
    const snap = await driver.invoke(
      {
        name: 'browser_snapshot',
        tabId,
        args: { rootRef: inputRef, maxNodes: 80 },
      },
      signal,
    );
    const snapText = snap.text ?? '';
    // snapshotAccessibilityTree(rootRef) clears prior revision refs and mints a fresh ref for the root node.
    const refreshedRef = parseSnapshotFirstRef(snapText);
    const existing = extractEditableSubtreeText(snapText);
    if (!existing) return { state: 'empty', refreshedRef };
    const targetNorm = normalizePromptText(promptText);
    const fingerprint = targetNorm.slice(0, PROMPT_FINGERPRINT_LEN);
    if (fingerprint && existing.includes(fingerprint)) {
      return { state: 'already_present', refreshedRef };
    }
    return { state: 'has_other_text', refreshedRef };
  } catch {
    // Graceful fallback when rootRef read fails due to site AXTree changes (ADR 5.4)
    return { state: 'empty' };
  }
}

export async function inspectEditablePromptState(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  inputRef: string,
  promptText: string,
  signal?: AbortSignal,
): Promise<EditablePromptState> {
  const inspected = await inspectEditablePrompt(driver, tabId, inputRef, promptText, signal);
  return inspected.state;
}

function parseSnapshotFirstMatch(text: string): { ref?: string; line?: string } {
  if (text.includes('(no matching elements)')) return {};
  for (const line of text.split('\n')) {
    if (line.includes('[disabled]')) continue;
    const match = /\[ref=(r[1-9]\d*-[1-9]\d*)\]/.exec(line);
    if (match?.[1]) return { ref: match[1], line };
  }
  return {};
}

function isControlAlreadyActive(line: string | undefined): boolean {
  if (!line) return false;
  return line.includes('[selected]') || line.includes('[pressed]') || line.includes('[checked]');
}

function matchesAnyPattern(
  line: string | undefined,
  patterns: readonly RegExp[] | undefined,
): boolean {
  if (!line || !patterns?.length) return false;
  // Strip textbox draft value="..." so user prompts quoting "问问 Gemini"/"Ask Gemini" do not spoof mode detection.
  const labelOnly = line.replace(/\bvalue="(?:[^"\\]|\\.)*"/g, '');
  return patterns.some((pattern) => pattern.test(labelOnly));
}

const MAX_TASK_SWITCH_ROUNDS = 3;

async function ensureTaskModeActive(params: {
  driver: CloudSessionBrowserDriver;
  tabId: string;
  provider: CloudSessionProvider;
  maxInitialAttempts: number;
  pollIntervalMs: number;
  signal?: AbortSignal;
}): Promise<{
  confirmed: boolean;
  latestUrl?: string;
  locatedInput?: { ref?: string; line?: string; latestUrl?: string };
}> {
  const { driver, tabId, provider, maxInitialAttempts, pollIntervalMs, signal } = params;
  const queries = provider.taskModeFindQueries;
  if (!queries?.length) return { confirmed: true };

  let latestUrl: string | undefined;

  for (let round = 0; round < MAX_TASK_SWITCH_ROUNDS; round += 1) {
    const toggle = await findFirstRefWithRetries(
      driver,
      tabId,
      queries,
      round === 0 ? Math.max(maxInitialAttempts, 6) : 2,
      pollIntervalMs,
      signal,
    );
    latestUrl = toggle.latestUrl ?? latestUrl;
    if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
      return { confirmed: false, latestUrl };
    }

    if (!toggle.ref) {
      // Toggle absent (e.g., already inside an active task composer); only confirm if input explicitly matches task mode.
      const fallbackInput = await findFirstRefWithRetries(
        driver,
        tabId,
        provider.inputFindQueries,
        1,
        Math.min(pollIntervalMs, 250),
        signal,
      );
      latestUrl = fallbackInput.latestUrl ?? latestUrl;
      if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
        return { confirmed: false, latestUrl };
      }
      if (
        !matchesAnyPattern(fallbackInput.line, provider.chatModeInputPatterns) &&
        matchesAnyPattern(fallbackInput.line, provider.taskModeInputPatterns)
      ) {
        return { confirmed: true, latestUrl, locatedInput: fallbackInput };
      }
      return { confirmed: false, latestUrl };
    }

    let toggleActive = isControlAlreadyActive(toggle.line);
    if (!toggleActive) {
      try {
        await driver.invoke({ name: 'browser_click', tabId, args: { target: toggle.ref } }, signal);
      } catch (error) {
        if (!isStalePageRefError(error)) throw error;
        const retried = await findFirstRefWithRetries(
          driver,
          tabId,
          queries,
          2,
          pollIntervalMs,
          signal,
        );
        latestUrl = retried.latestUrl ?? latestUrl;
        if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
          return { confirmed: false, latestUrl };
        }
        if (!retried.ref) continue;
        if (!isControlAlreadyActive(retried.line)) {
          try {
            await driver.invoke(
              { name: 'browser_click', tabId, args: { target: retried.ref } },
              signal,
            );
          } catch (retryError) {
            if (isStalePageRefError(retryError)) continue;
            throw retryError;
          }
        }
      }
      await defaultSleep(Math.min(pollIntervalMs, 400), signal);

      // Re-verify toggle state after clicking before allowing any text injection or submission.
      const verifiedToggle = await findFirstRefWithRetries(
        driver,
        tabId,
        queries,
        2,
        Math.min(pollIntervalMs, 250),
        signal,
      );
      latestUrl = verifiedToggle.latestUrl ?? latestUrl;
      if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
        return { confirmed: false, latestUrl };
      }
      toggleActive = isControlAlreadyActive(verifiedToggle.line);
    }

    const inputSnap = await findFirstRefWithRetries(
      driver,
      tabId,
      provider.inputFindQueries,
      2,
      Math.min(pollIntervalMs, 250),
      signal,
    );
    latestUrl = inputSnap.latestUrl ?? latestUrl;
    if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
      return { confirmed: false, latestUrl };
    }

    if (matchesAnyPattern(inputSnap.line, provider.chatModeInputPatterns)) {
      // Textbox is still explicitly plain Chat mode (e.g. "问问 Gemini"); retry switching.
      if (round + 1 < MAX_TASK_SWITCH_ROUNDS) {
        await defaultSleep(Math.min(pollIntervalMs, 300), signal);
      }
      continue;
    }

    if (toggleActive || matchesAnyPattern(inputSnap.line, provider.taskModeInputPatterns)) {
      return { confirmed: true, latestUrl, locatedInput: inputSnap };
    }

    if (round + 1 < MAX_TASK_SWITCH_ROUNDS) {
      await defaultSleep(Math.min(pollIntervalMs, 300), signal);
    }
  }

  return { confirmed: false, latestUrl };
}

export function parseSnapshotFirstRef(text: string): string | undefined {
  if (text.includes('(no matching elements)')) return undefined;
  for (const line of text.split('\n')) {
    if (line.includes('[disabled]')) continue;
    const match = /\[ref=(r[1-9]\d*-[1-9]\d*)\]/.exec(line);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

async function findFirstRefWithRetries(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  queries: readonly Record<string, unknown>[],
  maxAttempts: number,
  pollIntervalMs: number,
  signal?: AbortSignal,
): Promise<{ ref?: string; line?: string; latestUrl?: string }> {
  let latestUrl: string | undefined;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    signal?.throwIfAborted();
    for (const find of queries) {
      const snap = await driver.invoke(
        {
          name: 'browser_snapshot',
          tabId,
          args: { find },
        },
        signal,
      );
      const text = snap.text ?? '';
      latestUrl = parseSnapshotUrl(text) ?? latestUrl;
      const matched = parseSnapshotFirstMatch(text);
      if (matched.ref) return { ref: matched.ref, line: matched.line, latestUrl };
    }
    if (attempt + 1 < maxAttempts) {
      await defaultSleep(pollIntervalMs, signal);
    }
  }
  return { ref: undefined, latestUrl };
}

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
  const opened = await driver.invoke(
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
  const parsedOpen = parseOpenTabResult(opened.text ?? '');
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
      return {
        branchName,
        providerId: provider.id,
        status: 'fallback_clipboard',
        tabId,
        currentUrl: checkedUrl,
        sessionUrl: provider.extractSessionUrl(checkedUrl),
        promptText,
        message: `未能在 ${provider.displayName} 确认切换到「任务」模式（当前可能仍处于「对话」模式），已中止注入与发送以防误入对话模式，请手动切至「任务」模式后粘贴或重试。`,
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

  // auto-send mode: click Send button if available, otherwise re-focus textbox and press Enter.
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
      message: `已预填 Prompt，但未找到发送按钮，请手动点击发送。`,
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

export async function launchCloudSessionBatch(
  requests: readonly LaunchCloudSessionRequest[],
  driver: CloudSessionBrowserDriver,
  options: LaunchCloudSessionBatchOptions = {},
): Promise<LaunchCloudSessionResult[]> {
  const staggerMs = options.staggerMs ?? DEFAULT_STAGGER_MS;
  const sleepFn = options.sleep ?? defaultSleep;
  const results: LaunchCloudSessionResult[] = [];

  for (let index = 0; index < requests.length; index += 1) {
    const req = requests[index];
    if (!req) continue;
    if (index > 0 && staggerMs > 0) {
      await sleepFn(staggerMs, options.signal ?? req.signal);
    }
    try {
      const outcome = await launchCloudSession(
        {
          ...req,
          signal: req.signal ?? options.signal,
        },
        driver,
      );
      results.push(outcome);
    } catch (error) {
      results.push({
        branchName: req.branchName,
        providerId: req.provider.id,
        status: 'failed',
        promptText: req.promptText,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return results;
}
