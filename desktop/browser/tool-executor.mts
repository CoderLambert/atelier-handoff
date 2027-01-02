/**
 * @file 执行桌面原生浏览器的各类工具调用、CDP 挂载、弹窗竞态与导航稳定等待。
 * @implementation 临时挂载裁剪容器，按固定视口比例转换 CDP 鼠标坐标。聚焦已核对的提及草稿。
 * @updated 2027-01-02T14:27:08+08:00
 */
import type { BrowserWindow, View, WebContents, WebContentsView } from 'electron';
import { isDesktopBrowserReadOnlyTool, type DesktopBrowserCall } from '#shared/desktop/browser.js';
import { tryParseUrl } from '#shared/security/url-guard.js';
import { sleepAbortable } from '#shared/utils/async.js';
import {
  executeCdpClick,
  executeCdpFillForm,
  executeCdpHover,
  executeCdpPressKey,
  executeCdpScreenshot,
  executeCdpScroll,
  executeCdpSelectOption,
  executeCdpType,
  executeCdpWaitFor,
  formatPendingDialogNotice,
  parseJavascriptDialogOpening,
  type BrowserRefTarget,
  type CdpExpectedInputHooks,
  type PendingBrowserDialog,
} from './cdp-driver.mjs';
import { settleAfterAction } from './cdp-driver/page-helpers.mjs';
import { guardGeminiControl, focusMentionDraft } from './gemini/control.mjs';
import { assertGeminiOrigin, geminiDialogObservation } from './gemini/observation.mjs';
import {
  geminiRestoreBudgetMs,
  isGeminiRestoreThread,
  warmGeminiRestore,
} from './gemini/restore.mjs';
import { clickGeminiSendButton } from './gemini/send.mjs';
import type { BrowserOperationContext } from './operation-lifecycle.mjs';
import { snapshotCurrentPage } from './snapshot-page.mjs';

export interface ExecutableBrowserTab extends CdpExpectedInputHooks {
  readonly id: string;
  readonly owner: BrowserWindow;
  readonly view: WebContentsView;
  readonly clipView?: View;
  readonly refs: Map<string, BrowserRefTarget>;
  geminiScale?: number;
  cdpBound?: boolean;
  pageEnabled?: boolean;
  pendingDialog?: PendingBrowserDialog;
  onDialogOpened?: (dialog: PendingBrowserDialog) => void;
}

export interface BrowserToolExecutorDeps {
  readonly tab: ExecutableBrowserTab;
  readonly wc: WebContents;
  readonly request: DesktopBrowserCall;
  readonly context: BrowserOperationContext;
  readonly siteUrl: (value: string) => string;
  readonly isVisible: () => boolean;
  readonly assertOwned: () => void;
  readonly nextRevision: () => number;
}

export type BrowserToolResult =
  | { text: string; png?: undefined }
  | { png: string; text?: undefined };

async function ensureCdp(
  tab: ExecutableBrowserTab,
  wc: WebContents,
  send: (name: string, params?: object) => Promise<unknown>,
): Promise<void> {
  const cdp = wc.debugger;
  if (!cdp.isAttached()) {
    cdp.attach('1.3');
    tab.pageEnabled = false;
  }
  if (!tab.cdpBound) {
    tab.cdpBound = true;
    cdp.on('detach', () => {
      tab.pageEnabled = false;
      tab.pendingDialog = undefined;
    });
    cdp.on('message', (_event, method, params: unknown) => {
      if (method === 'Page.javascriptDialogOpening') {
        const dialog = parseJavascriptDialogOpening(params);
        if (dialog) {
          tab.pendingDialog = dialog;
          tab.onDialogOpened?.(dialog);
        }
      } else if (method === 'Page.javascriptDialogClosed') {
        tab.pendingDialog = undefined;
      }
    });
  }
  if (!tab.pageEnabled) {
    await send('Page.enable');
    tab.pageEnabled = true;
  }
}

async function navigateWithWaitUntil(
  wc: WebContents,
  destination: string,
  waitUntil: 'domcontentloaded' | 'load',
  signal: AbortSignal,
  waitForNative: <V>(pending: Promise<V>) => Promise<V>,
  dialogOpened: Promise<PendingBrowserDialog>,
): Promise<PendingBrowserDialog | undefined> {
  if (waitUntil === 'load') {
    let dialogWon = false;
    const loadWork = waitForNative(wc.loadURL(destination)).then(
      () => undefined,
      (error: unknown) => {
        if (dialogWon) return new Promise<never>(() => {});
        throw error;
      },
    );
    const dialogWork = dialogOpened.then((dialog) => {
      dialogWon = true;
      return dialog;
    });
    return Promise.race([loadWork, dialogWork]);
  }

  let resolvedEarly = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  let onDomReady: (() => void) | undefined;
  let onFinishLoad: (() => void) | undefined;

  const loadPromise = wc.loadURL(destination);
  const guardedLoad = loadPromise.then(
    () => undefined,
    (error: unknown) => {
      if (resolvedEarly) return new Promise<never>(() => {});
      throw error;
    },
  );

  const domReadyPromise = new Promise<undefined>((resolve) => {
    const complete = () => {
      resolvedEarly = true;
      if (settleTimer) clearTimeout(settleTimer);
      resolve(undefined);
    };
    onFinishLoad = complete;
    onDomReady = () => {
      if (settleTimer) return;
      settleTimer = setTimeout(complete, 400);
    };
    onAbort = () => {
      if (settleTimer) clearTimeout(settleTimer);
    };
    wc.once('dom-ready', onDomReady);
    wc.once('did-finish-load', onFinishLoad);
    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    return await Promise.race([
      waitForNative(Promise.race([guardedLoad, domReadyPromise])),
      dialogOpened.then((dialog) => {
        resolvedEarly = true;
        return dialog;
      }),
    ]);
  } finally {
    if (settleTimer) clearTimeout(settleTimer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
    if (onDomReady) wc.removeListener('dom-ready', onDomReady);
    if (onFinishLoad) wc.removeListener('did-finish-load', onFinishLoad);
  }
}

async function withAttachedTabView<T>(
  tab: BrowserToolExecutorDeps['tab'],
  isVisible: () => boolean,
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  const contentView = tab.owner?.contentView;
  const root = tab.clipView ?? tab.view;
  const detached =
    Boolean(contentView && Array.isArray(contentView.children)) &&
    !contentView.children.includes(root);
  signal.throwIfAborted();
  try {
    if (detached) {
      const bounds = tab.view.getBounds();
      if (bounds.width < 1 || bounds.height < 1)
        tab.view.setBounds({ x: 0, y: 0, width: 960, height: 640 });
      contentView.addChildView(root, 0);
      await sleepAbortable(34, signal);
      signal.throwIfAborted();
    }
    return await work();
  } finally {
    if (detached && !isVisible() && !tab.owner.isDestroyed() && contentView.children.includes(root))
      contentView.removeChildView(root);
  }
}

export async function executeBrowserTool(
  deps: BrowserToolExecutorDeps,
): Promise<BrowserToolResult> {
  const { tab, wc, request, context, siteUrl, isVisible, assertOwned, nextRevision } = deps;
  const { signal, waitForNative, markInputDispatched } = context;
  const { allowedOrigins } = request;
  const cdp = wc.debugger;
  const geminiSnapshot = request.name === 'browser_snapshot' && request.args.geminiTask;

  if (tab.pendingDialog && request.name !== 'browser_handle_dialog' && !geminiSnapshot) {
    return { text: formatPendingDialogNotice(tab.pendingDialog, false) };
  }

  let resolveDialog: ((dialog: PendingBrowserDialog) => void) | undefined;
  const dialogOpened = new Promise<PendingBrowserDialog>((resolve) => {
    resolveDialog = resolve;
  });
  tab.onDialogOpened = (dialog) => {
    resolveDialog?.(dialog);
  };

  const readOnly = isDesktopBrowserReadOnlyTool(request.name);

  const send = async (name: string, params?: object): Promise<unknown> => {
    signal.throwIfAborted();
    if (!readOnly && (name.startsWith('Input.') || name === 'Page.handleJavaScriptDialog'))
      markInputDispatched();
    if (
      name === 'Input.dispatchMouseEvent' &&
      tab.geminiScale &&
      params &&
      'x' in params &&
      'y' in params &&
      typeof params.x === 'number' &&
      typeof params.y === 'number'
    ) {
      params = { ...params, x: params.x * tab.geminiScale, y: params.y * tab.geminiScale };
    }
    const result: unknown = await waitForNative(cdp.sendCommand(name, params));
    signal.throwIfAborted();
    return result;
  };

  const raceDialog = async <V,>(
    work: Promise<V>,
  ): Promise<{ dialog: PendingBrowserDialog } | { value: V }> => {
    let dialogWon = false;
    const guardedWork = work.then(
      (value) => ({ value }),
      (error: unknown) => {
        if (dialogWon) return new Promise<never>(() => {});
        throw error;
      },
    );
    const guardedDialog = dialogOpened.then((dialog) => {
      dialogWon = true;
      return { dialog };
    });
    return Promise.race([guardedWork, guardedDialog]);
  };

  const snapshot = (args?: Extract<DesktopBrowserCall, { name: 'browser_snapshot' }>['args']) =>
    snapshotCurrentPage({
      wc,
      send,
      refs: tab.refs,
      revision: nextRevision(),
      args,
      assertTabOwned: assertOwned,
      signal,
    });

  const withOptionalSnapshot = async (
    text: string,
    includeSnapshot?: boolean,
  ): Promise<{ text: string }> => {
    if (!includeSnapshot || signal.aborted) return { text };
    const currentUrl = wc.getURL();
    if (!currentUrl || currentUrl === 'about:blank') return { text };
    await ensureCdp(tab, wc, send);
    const snap = await snapshot();
    return { text: `${text}\n\n${snap.text}` };
  };

  if (request.name === 'browser_open_tab') {
    const destination = siteUrl(request.args.url);
    if (allowedOrigins && !allowedOrigins.includes(new URL(destination).origin))
      throw new Error('站点未在项目的浏览器授权范围内。');
    const { activate, waitUntil, geminiRestore } = request.args;
    const restore = geminiRestore && activate === false && isGeminiRestoreThread(destination);
    const dialog = await withAttachedTabView(tab, isVisible, signal, async () => {
      const deadline = performance.now() + geminiRestoreBudgetMs;
      const navigationDialog = await navigateWithWaitUntil(
        wc,
        destination,
        waitUntil ?? 'domcontentloaded',
        signal,
        waitForNative,
        dialogOpened,
      );
      if (!restore || navigationDialog) return navigationDialog;
      if (tab.pendingDialog) return tab.pendingDialog;
      await warmGeminiRestore({
        wc,
        url: destination,
        deadline,
        signal,
        dialogOpened,
        send,
        ensureCdp: (boundedSend) => ensureCdp(tab, wc, boundedSend),
        assertOwned,
      });
      return tab.pendingDialog;
    });
    if (dialog && restore) {
      signal.throwIfAborted();
      return { text: `tabId: ${tab.id}\ngemini-restore: approval` };
    }
    if (dialog) return { text: `tabId: ${tab.id}\n${formatPendingDialogNotice(dialog, true)}` };
    signal.throwIfAborted();
    assertOwned();
    return { text: `tabId: ${tab.id}\n已打开 ${wc.getURL()}\n页面标题：${wc.getTitle()}` };
  }

  if (request.name === 'browser_navigate') {
    const destination = siteUrl(request.args.url);
    if (allowedOrigins && !allowedOrigins.includes(new URL(destination).origin))
      throw new Error('站点未在项目的浏览器授权范围内。');
    // Only attach CDP before loadURL if a page is already loaded (e.g. to catch beforeunload).
    // A brand-new WebContentsView has no renderer yet, so Page.enable before the first loadURL hangs.
    const existingUrl = wc.getURL();
    if (existingUrl && existingUrl !== 'about:blank' && cdp.isAttached()) {
      await ensureCdp(tab, wc, send);
    }
    const dialog = await withAttachedTabView(tab, isVisible, signal, () =>
      navigateWithWaitUntil(
        wc,
        destination,
        request.args.waitUntil ?? 'domcontentloaded',
        signal,
        waitForNative,
        dialogOpened,
      ),
    );
    if (dialog) return { text: formatPendingDialogNotice(dialog, true) };
    signal.throwIfAborted();
    assertOwned();
    return withOptionalSnapshot(
      `已打开 ${wc.getURL()}\n页面标题：${wc.getTitle()}`,
      request.args.includeSnapshot,
    );
  }

  const url = wc.getURL();
  if (!url || url === 'about:blank') throw new Error('当前标签尚未打开网页，请先打开网址。');
  const parsedCurrentUrl = tryParseUrl(url);
  if (allowedOrigins && (!parsedCurrentUrl || !allowedOrigins.includes(parsedCurrentUrl.origin)))
    throw new Error('当前页面未在项目的浏览器授权范围内。');
  if (geminiSnapshot) {
    tab.refs.clear();
    assertGeminiOrigin(url);
    if (tab.pendingDialog) return geminiDialogObservation(url);
  }

  if (request.name === 'browser_handle_dialog') {
    if (!tab.pendingDialog) return { text: '当前没有打开的浏览器弹窗。' };
    await ensureCdp(tab, wc, send);
    await send('Page.handleJavaScriptDialog', {
      accept: request.args.accept,
      promptText: request.args.promptText,
    });
    tab.pendingDialog = undefined;
    const nextDialog = await settleAfterAction(wc, signal, waitForNative, dialogOpened);
    if (nextDialog) return { text: formatPendingDialogNotice(nextDialog, true) };
    assertOwned();
    return withOptionalSnapshot(
      `已${request.args.accept ? '确认' : '取消'}浏览器弹窗。\n当前地址：${wc.getURL()}\n页面标题：${wc.getTitle()}`,
      request.args.includeSnapshot,
    );
  }

  if (request.name === 'browser_navigate_history') {
    await ensureCdp(tab, wc, send);
    const { action } = request.args;
    if (action === 'back' && !wc.navigationHistory.canGoBack())
      return { text: '当前标签没有可后退的历史页面。' };
    if (action === 'forward' && !wc.navigationHistory.canGoForward())
      return { text: '当前标签没有可前进的历史页面。' };
    let finish = () => {};
    const loaded = new Promise<void>((resolve) => {
      finish = () => resolve();
      wc.once('did-finish-load', finish);
      wc.once('did-fail-load', finish);
      wc.once('did-stop-loading', finish);
      wc.once('did-navigate-in-page', finish);
    });
    try {
      if (action === 'back') wc.navigationHistory.goBack();
      else if (action === 'forward') wc.navigationHistory.goForward();
      else wc.reload();
      const outcome = await raceDialog(waitForNative(loaded));
      if ('dialog' in outcome) return { text: formatPendingDialogNotice(outcome.dialog, true) };
    } finally {
      wc.removeListener('did-finish-load', finish);
      wc.removeListener('did-fail-load', finish);
      wc.removeListener('did-stop-loading', finish);
      wc.removeListener('did-navigate-in-page', finish);
    }
    signal.throwIfAborted();
    assertOwned();
    return withOptionalSnapshot(
      `当前地址：${wc.getURL()}\n页面标题：${wc.getTitle()}`,
      request.args.includeSnapshot,
    );
  }

  await ensureCdp(tab, wc, send);

  if (request.name === 'browser_take_screenshot') {
    return withAttachedTabView(tab, isVisible, signal, async () => {
      try {
        const shot = await executeCdpScreenshot({ send }, { fullPage: request.args.fullPage });
        signal.throwIfAborted();
        assertOwned();
        return shot;
      } catch (error) {
        if (request.args.fullPage || signal.aborted) throw error;
        const capture = await waitForNative(wc.capturePage(undefined, { stayHidden: false }));
        signal.throwIfAborted();
        assertOwned();
        return { png: capture.toPNG().toString('base64') };
      }
    });
  }

  if (request.name === 'browser_snapshot') {
    const observed = geminiSnapshot
      ? await withAttachedTabView(tab, isVisible, signal, () => snapshot(request.args))
      : await snapshot(request.args);
    if (geminiSnapshot && tab.pendingDialog) {
      tab.refs.clear();
      return geminiDialogObservation(wc.getURL());
    }
    return observed;
  }

  const cdpSession = guardGeminiControl(
    request,
    {
      refs: tab.refs,
      hooks: tab,
      send,
      zoomFactor: () => wc.getZoomFactor() * (tab.geminiScale ?? 1),
      platform: process.platform,
    },
    () => wc.getURL(),
  );

  if (request.name === 'browser_scroll') {
    await withAttachedTabView(tab, isVisible, signal, () =>
      executeCdpScroll(cdpSession, {
        direction: request.args.direction,
        amount: request.args.amount,
        targetRef: request.args.target ?? request.args.ref,
      }),
    );
    assertOwned();
    return withOptionalSnapshot('已滚动页面。', request.args.includeSnapshot);
  }
  if (request.name === 'browser_hover') {
    await withAttachedTabView(tab, isVisible, signal, () =>
      executeCdpHover(cdpSession, request.args.target ?? request.args.ref),
    );
    assertOwned();
    return withOptionalSnapshot('已将指针悬停到目标元素。', request.args.includeSnapshot);
  }
  if (request.name === 'browser_wait_for') {
    const waited = await executeCdpWaitFor(cdpSession, {
      text: request.args.text,
      textGone: request.args.textGone,
      timeoutMs: request.args.timeoutMs,
      signal,
    });
    assertOwned();
    return withOptionalSnapshot(waited.text, request.args.includeSnapshot);
  }

  return withAttachedTabView(tab, isVisible, signal, async () => {
    const actionWork = (async (): Promise<string> => {
      if (request.name === 'browser_type') {
        await executeCdpType(
          cdpSession,
          request.args.target ?? request.args.ref,
          request.args.text,
          {
            clear: request.args.clear,
            submit: request.args.submit,
          },
        );
        return '已输入文本。';
      }
      if (request.name === 'browser_fill_form') {
        const { filledCount } = await executeCdpFillForm(cdpSession, request.args.fields);
        return `已批量填写 ${filledCount} 项表单字段。`;
      }
      if (request.name === 'browser_press_key') {
        if (request.args.geminiMentionDraft !== undefined)
          await focusMentionDraft(request.args, send, () => wc.getURL(), assertOwned);
        await executeCdpPressKey(cdpSession, request.args.key, request.args.modifiers);
        return `已按下按键 ${request.args.key}。`;
      }
      if (request.name === 'browser_select_option') {
        const selected = await executeCdpSelectOption(
          cdpSession,
          request.args.target ?? request.args.ref,
          { value: request.args.value, label: request.args.label },
        );
        return `已选中选项：${selected.selectedLabel}（${selected.selectedValue}）。`;
      }
      const clickRef = request.args.target ?? request.args.ref;
      const target = tab.refs.get(clickRef ?? '');
      if (target?.gemini?.control === 'sendRef') {
        await clickGeminiSendButton(
          cdpSession.send,
          () => wc.getURL(),
          target,
          markInputDispatched,
        );
      } else {
        await executeCdpClick(cdpSession, clickRef, {
          doubleClick: request.args.doubleClick,
          button: request.args.button,
        });
      }
      return '已点击目标元素。';
    })();

    const outcome = await raceDialog(actionWork);
    if ('dialog' in outcome) return { text: formatPendingDialogNotice(outcome.dialog, true) };
    const postDialog = await settleAfterAction(wc, signal, waitForNative, dialogOpened);
    if (postDialog) return { text: formatPendingDialogNotice(postDialog, true) };
    assertOwned();
    return withOptionalSnapshot(
      `${outcome.value}\n当前地址：${wc.getURL()}\n页面标题：${wc.getTitle()}`,
      request.args.includeSnapshot,
    );
  });
}
