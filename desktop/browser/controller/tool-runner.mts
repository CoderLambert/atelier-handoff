/**
 * @file 负责 Agent 侧原生浏览器工具调用的标签路由、操作生命周期托管与执行委托。
 * @implementation 协调工具生命周期、接管与后台 Gemini 任务页的固定视口。
 * @updated 2027-01-02T13:42:00+08:00
 */
import {
  desktopBrowserTimeoutMs,
  isDesktopBrowserReadOnlyTool,
  type DesktopBrowserCall,
} from '#shared/desktop/browser.js';
import { geminiWebOrigin } from '#shared/desktop/gemini-observation.js';
import { tryParseUrl } from '#shared/security/url-guard.js';
import { isGeminiRestoreThread } from '../gemini/restore.mjs';
import { runBrowserOperation } from '../operation-lifecycle.mjs';
import { executeBrowserTool, type BrowserToolResult } from '../tool-executor.mjs';
import type { BrowserControllerOps, BrowserTab } from './types.mjs';

export async function runControllerTool(
  ops: BrowserControllerOps,
  request: DesktopBrowserCall,
): Promise<BrowserToolResult> {
  const { store } = ops;
  const { projectId, allowedOrigins } = request;
  if (ops.isProjectDisabled(projectId)) throw ops.createPluginDisabledError();
  let restoringGemini = false;
  let tab: BrowserTab;
  if (request.name === 'browser_open_tab') {
    const destination = ops.siteUrl(request.args.url);
    if (allowedOrigins && !allowedOrigins.includes(new URL(destination).origin))
      throw new Error('站点未在项目的浏览器授权范围内。');
    if (request.args.geminiStartupRecovery) {
      const source = request.tabId && store.tabs.get(request.tabId);
      if (!source || source.projectId !== projectId || !ops.ownsTab(source)) {
        throw new Error('该标签不属于当前项目。');
      }
      if (store.human.has(source.id) || store.transferring.has(source.id)) {
        throw new Error('浏览器由用户控制。');
      }
      if (source.busy) throw new Error('该浏览器标签正在处理上一条操作，请稍后重试。');
      const previous = tryParseUrl(ops.tabContents(source).getURL());
      const target = new URL(destination);
      if (
        !previous ||
        previous.origin !== geminiWebOrigin ||
        previous.username ||
        previous.password ||
        previous.searchParams.has('authuser') ||
        !/^\/(?:u\/\d+\/)?app\/?$/u.test(previous.pathname) ||
        target.href !== geminiWebOrigin + previous.pathname.replace(/\/$/u, '')
      ) {
        throw new Error('Gemini 启动页面已变化。');
      }
    }
    restoringGemini =
      request.args.geminiRestore === true &&
      request.args.activate === false &&
      isGeminiRestoreThread(destination);
    tab = ops.createTab(projectId);
    if (request.args.activate !== false) {
      store.selected.set(projectId, tab.id);
      ops.repaint(projectId);
    }
    store.agentTarget.set(projectId, tab.id);
  } else if (request.tabId) {
    const targeted = store.tabs.get(request.tabId);
    if (!targeted || targeted.projectId !== projectId) {
      throw new Error('该标签不属于当前项目。');
    }
    tab = targeted;
    ops.tabContents(tab);
  } else {
    tab = ops.getTab(projectId, 'agent');
  }
  if (store.human.has(tab.id) || store.transferring.has(tab.id))
    throw new Error('浏览器由用户控制。');
  if (tab.busy) throw new Error('该浏览器标签正在处理上一条操作，请稍后重试。');
  const wc = ops.tabContents(tab);
  const cdp = wc.debugger;
  const readOnly = isDesktopBrowserReadOnlyTool(request.name);
  const navigationUrl =
    request.name === 'browser_open_tab' || request.name === 'browser_navigate'
      ? tryParseUrl(request.args.url)
      : null;
  const guardedGeminiNavigation =
    navigationUrl?.protocol === 'https:' &&
    navigationUrl.origin === geminiWebOrigin &&
    allowedOrigins?.includes(geminiWebOrigin);
  if (
    guardedGeminiNavigation &&
    request.name === 'browser_open_tab' &&
    request.args.activate === false &&
    navigationUrl &&
    /^\/(?:u\/\d+\/)?app(?:\/[\w-]+)?\/?$/u.test(navigationUrl.pathname)
  ) {
    tab.geminiScale = 1;
  }
  let restoreTaken = false;
  let geminiVerificationRequired = false;

  return runBrowserOperation({
    id: request.id,
    timeoutMs: desktopBrowserTimeoutMs(request.name),
    readOnly,
    isNavigate:
      request.name === 'browser_open_tab' ||
      request.name === 'browser_navigate' ||
      request.name === 'browser_navigate_history',
    attachHandle: (handle) => {
      tab.operation = handle;
      tab.busy = true;
      tab.allowedOrigins = allowedOrigins;
      if (guardedGeminiNavigation) {
        tab.onGeminiVerificationRequired = () => {
          geminiVerificationRequired = true;
        };
      }
    },
    isCurrentOperation: () => tab.operation?.id === request.id,
    canAct: () => ops.ownsTab(tab),
    isRendererCrashed: () => ops.ownsTab(tab) && wc.isCrashed(),
    onAbortCleanup: () => {
      restoreTaken = restoringGemini && store.transferring.has(tab.id);
      geminiVerificationRequired = false;
      tab.onGeminiVerificationRequired = undefined;
      tab.refs.clear();
      tab.expectedKey = undefined;
      tab.expectedMouse = undefined;
      tab.onDialogOpened = undefined;
    },
    onStopReadOnly: () => {
      if (
        (request.name === 'browser_snapshot' || request.name === 'browser_take_screenshot') &&
        cdp.isAttached()
      )
        cdp.detach();
    },
    onStopNavigate: () => wc.stop(),
    onReplaceStuckTab: () => ops.replaceTab(tab),
    onRendererCrashed: (error) => ops.replaceTab(tab, error),
    onBeforeRun: () => ops.state(projectId, tab),
    onFinally: () => {
      tab.operation = undefined;
      tab.busy = false;
      tab.onDialogOpened = undefined;
      tab.onGeminiVerificationRequired = undefined;
      ops.state(projectId, tab);
    },
    execute: async (context) => {
      if (tab.extensionsReady) await context.waitForNative(tab.extensionsReady);
      context.signal.throwIfAborted();
      ops.tabContents(tab);
      const assertNotBlockedByVerification = () => {
        if (geminiVerificationRequired && !context.signal.aborted && ops.ownsTab(tab))
          throw new Error('GEMINI_VERIFICATION_REQUIRED');
      };
      const result = await executeBrowserTool({
        tab,
        wc,
        request,
        context,
        siteUrl: ops.siteUrl,
        isVisible: () => store.visibleTabs.has(tab),
        assertOwned: () => {
          ops.tabContents(tab);
        },
        nextRevision: () => ++store.generation,
      }).catch((error: unknown) => {
        assertNotBlockedByVerification();
        throw error;
      });
      assertNotBlockedByVerification();
      return result;
    },
  }).catch((error: unknown) => {
    if (restoreTaken && ops.ownsTab(tab)) {
      return { text: `tabId: ${tab.id}\ngemini-restore: human_controlled` };
    }
    throw error;
  });
}
