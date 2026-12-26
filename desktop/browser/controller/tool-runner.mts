/**
 * @file 负责 Agent 侧原生浏览器工具调用的标签路由、操作生命周期托管与执行委托。
 * @implementation 协调 browser_open_tab / tabId 路由、控制权互斥校验、超时与崩溃回退以及 executeBrowserTool 调用。
 * @updated 2026-12-26T09:42:00-06:00
 */
import {
  desktopBrowserTimeoutMs,
  isDesktopBrowserReadOnlyTool,
  type DesktopBrowserCall,
} from '#shared/desktop/browser.js';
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
  let tab: BrowserTab;
  if (request.name === 'browser_open_tab') {
    const destination = ops.siteUrl(request.args.url);
    if (allowedOrigins && !allowedOrigins.includes(new URL(destination).origin))
      throw new Error('站点未在项目的浏览器授权范围内。');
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
    },
    isCurrentOperation: () => tab.operation?.id === request.id,
    canAct: () => ops.ownsTab(tab),
    isRendererCrashed: () => ops.ownsTab(tab) && wc.isCrashed(),
    onAbortCleanup: () => {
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
      ops.state(projectId, tab);
    },
    execute: async (context) => {
      if (tab.extensionsReady) await context.waitForNative(tab.extensionsReady);
      context.signal.throwIfAborted();
      ops.tabContents(tab);
      return executeBrowserTool({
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
      });
    },
  });
}
