/**
 * @file 提供原生浏览器 CDP 页面等待、JS 弹窗解析格式化与截图能力。
 * @implementation 支持可取消轮询等待文本出现/消失、解析 Page.javascriptDialogOpening 事件参数，并调用 Page.captureScreenshot 生成 PNG Base64。
 * @updated 2027-01-01T20:00:00+08:00
 */
import type { WebContents } from 'electron';
import { z } from 'zod';
import { callFunctionResultSchema, screenshotSchema, type CdpTabSession } from './core.mjs';

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function executeCdpWaitFor(
  session: Pick<CdpTabSession, 'send'>,
  options: {
    text?: string;
    textGone?: string;
    timeoutMs?: number;
    signal: AbortSignal;
  },
): Promise<{ text: string }> {
  const { text, textGone, signal } = options;
  const limitMs = options.timeoutMs ?? (text || textGone ? 10_000 : 1_000);

  if (!text && !textGone) {
    await abortableDelay(limitMs, signal);
    return { text: `已等待 ${limitMs} 毫秒。` };
  }

  const deadline = Date.now() + limitMs;
  while (true) {
    signal.throwIfAborted();
    const evaluated = callFunctionResultSchema.parse(
      await session.send('Runtime.evaluate', {
        expression:
          '(document.body && (document.body.innerText || document.body.textContent)) || ""',
        returnByValue: true,
      }),
    );
    const bodyText = typeof evaluated.result.value === 'string' ? evaluated.result.value : '';
    const hasExpected = text === undefined || bodyText.includes(text);
    const isGone = textGone === undefined || !bodyText.includes(textGone);
    if (hasExpected && isGone) {
      return { text: '等待条件已满足。' };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(`在 ${limitMs} 毫秒内未满足等待条件。`);
    }
    await abortableDelay(Math.min(150, remaining), signal);
  }
}

export interface PendingBrowserDialog {
  readonly type: string;
  readonly message: string;
  readonly url: string;
  readonly defaultPrompt?: string;
}

const dialogOpeningSchema = z.object({
  type: z.string().min(1),
  message: z.string(),
  url: z.string().optional(),
  defaultPrompt: z.string().optional(),
});

export async function settleAfterAction(
  wc: WebContents,
  signal: AbortSignal,
  waitForNative: <V>(pending: Promise<V>) => Promise<V>,
  dialogOpened: Promise<PendingBrowserDialog>,
): Promise<PendingBrowserDialog | undefined> {
  let navStarted = false;
  const onNav = (_event: unknown, _url: string, isInPlace: boolean, isMainFrame: boolean) => {
    if (isMainFrame && !isInPlace) navStarted = true;
  };
  wc.on('did-start-navigation', onNav);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const shortWait = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), 150);
    onAbort = () => {
      if (timer) clearTimeout(timer);
      resolve(undefined);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  let maybeDialog: PendingBrowserDialog | undefined;
  try {
    maybeDialog = await Promise.race([shortWait, dialogOpened]);
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
    wc.removeListener('did-start-navigation', onNav);
  }
  if (maybeDialog) return maybeDialog;
  if (!navStarted || signal.aborted || !wc.isLoadingMainFrame()) return undefined;

  let done = () => {};
  const settled = new Promise<undefined>((resolve) => {
    done = () => resolve(undefined);
    wc.once('did-finish-load', done);
    wc.once('did-fail-load', done);
    wc.once('did-stop-loading', done);
  });
  try {
    return await Promise.race([waitForNative(settled), dialogOpened]);
  } finally {
    wc.removeListener('did-finish-load', done);
    wc.removeListener('did-fail-load', done);
    wc.removeListener('did-stop-loading', done);
  }
}

export function parseJavascriptDialogOpening(params: unknown): PendingBrowserDialog | undefined {
  const parsed = dialogOpeningSchema.safeParse(params);
  if (!parsed.success) return undefined;
  return {
    type: parsed.data.type,
    message: parsed.data.message,
    url: parsed.data.url ?? '',
    defaultPrompt: parsed.data.defaultPrompt,
  };
}

export function formatPendingDialogNotice(
  dialog: PendingBrowserDialog,
  triggeredByAction: boolean,
): string {
  const promptPart =
    dialog.defaultPrompt !== undefined && dialog.defaultPrompt.length > 0
      ? `，默认输入：${JSON.stringify(dialog.defaultPrompt)}`
      : '';
  const prefix = triggeredByAction ? '网页操作已触发浏览器弹窗' : '当前页面存在未处理的浏览器弹窗';
  return `${prefix}（类型：${dialog.type}，内容：${JSON.stringify(dialog.message)}${promptPart}）。请根据任务需要调用 browser_handle_dialog 选择确认或取消。`;
}

export async function executeCdpScreenshot(
  session: Pick<CdpTabSession, 'send'>,
  options?: { fullPage?: boolean },
): Promise<{ png: string }> {
  const result = screenshotSchema.parse(
    await session.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: Boolean(options?.fullPage),
    }),
  );
  return { png: result.data };
}
