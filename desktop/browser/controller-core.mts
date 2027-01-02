/**
 * @file 实现项目原生浏览器控制器的纯运行时核心入口（按 tabId 隔离控制权与后台离屏视口）。
 * @implementation 在观察、接管和布局切换时同步滚轮归属，验证裁剪容器归属。
 * @updated 2027-01-02T13:58:27+08:00
 */
import type { BrowserWindow, WebContents } from 'electron';
import { AppError } from '#shared/errors.js';
import { isWorkbenchAdminTarget, tryParseUrl } from '#shared/security/url-guard.js';
import {
  desktopBrowserChannels,
  desktopBrowserStateSchema,
  desktopBrowserUrlSchema,
  type DesktopBrowserCall,
  type DesktopBrowserLayout,
} from '#shared/desktop/browser.js';
import type { BrowserToolResult } from './tool-executor.mjs';
import { bindControllerIpc } from './controller/ipc-handlers.mjs';
import { detachTabView, hideVisibleTabs, showBrowserLayout } from './controller/layout.mjs';
import { createBrowserTab } from './controller/tab-factory.mjs';
import { runControllerTool } from './controller/tool-runner.mjs';
import {
  defaultOffscreenBrowserBounds,
  type BrowserControllerOps,
  type BrowserControllerRuntime,
  type BrowserControllerState,
  type BrowserDownloadsAdapter,
  type BrowserHost,
  type BrowserTab,
} from './controller/types.mjs';

export {
  defaultOffscreenBrowserBounds,
  type BrowserControllerRuntime,
  type BrowserDownloadsAdapter,
  type BrowserHost,
};

export function createBrowserControllerCore(host: BrowserHost, runtime: BrowserControllerRuntime) {
  const store: BrowserControllerState = {
    visibleTabs: new Set<BrowserTab>(),
    publishedLayout: undefined,
    generation: 0,
    activeDisposalGuards: new Map(),
    selected: new Map<string, string>(),
    agentTarget: new Map<string, string>(),
    human: new Set<string>(),
    transferring: new Set<string>(),
    tabs: new Map<string, BrowserTab>(),
    contentsOwners: new WeakMap<WebContents, BrowserTab>(),
  };

  let pluginGlobalEnabled = true;
  const pluginByProject = new Map<string, boolean>();
  const createPluginDisabledError = () =>
    new AppError('PLUGIN_DISABLED', '内置浏览器插件已停用。', 403);
  const isProjectDisabled = (projectId: string): boolean => {
    const override = pluginByProject.get(projectId);
    return override !== undefined ? !override : !pluginGlobalEnabled;
  };

  const projectTabs = (projectId: string) =>
    [...store.tabs.values()].filter((tab) => tab.projectId === projectId);
  const current = (projectId: string) => store.tabs.get(store.selected.get(projectId) ?? '');

  const downloads = runtime.createDownloads(state, (contents, url) => {
    const tab = store.contentsOwners.get(contents);
    if (!tab || !ownsTab(tab) || !store.human.has(tab.id)) return undefined;
    try {
      siteUrl(url);
      return {
        projectId: tab.projectId,
        async findLinkTitle(originalUrl: string) {
          const href = siteUrl(originalUrl);
          const title: unknown = await tabContents(tab).executeJavaScriptInIsolatedWorld(1001, [
            {
              code: `(() => {
              const titles = new Set();
              for (const link of document.links) {
                if (link.href !== ${JSON.stringify(href)}) continue;
                const text = (link.innerText || link.textContent || '').trim().slice(0, 240);
                if (text) titles.add(text);
                if (titles.size > 1) return '';
              }
              return titles.values().next().value || '';
            })()`,
            },
          ]);
          if (ownsTab(tab) && typeof title === 'string') return title;
          return undefined;
        },
      };
    } catch {
      return undefined;
    }
  });

  function hostWindow(): BrowserWindow {
    const window = host.getWindow();
    if (!window || window.isDestroyed() || window.webContents.isDestroyed() || host.isStopping())
      throw new Error('工作台窗口不可用。');
    return window;
  }

  function ownsTab(tab: BrowserTab): boolean {
    const window = host.getWindow();
    if (
      !window ||
      window.isDestroyed() ||
      tab.owner !== window ||
      store.tabs.get(tab.id) !== tab ||
      tab.view.webContents.isDestroyed() ||
      store.contentsOwners.get(tab.view.webContents) !== tab
    )
      return false;
    const attachedOwner = runtime.BrowserWindow.fromWebContents(tab.view.webContents);
    return (
      (!attachedOwner || attachedOwner === tab.owner) &&
      (!store.visibleTabs.has(tab) ||
        tab.owner.contentView.children.includes(tab.clipView ?? tab.view))
    );
  }

  function tabContents(tab: BrowserTab): WebContents {
    hostWindow();
    if (!ownsTab(tab)) throw new Error('浏览器视图不属于当前项目或窗口。');
    return tab.view.webContents;
  }

  function siteUrl(value: string): string {
    const origin = host.getOrigin();
    const url = new URL(desktopBrowserUrlSchema.parse(value));
    if (!origin || !tryParseUrl(origin)) throw new Error('工作台服务尚未就绪。');
    if (isWorkbenchAdminTarget(url.href, origin))
      throw new Error('原生浏览器不能打开工作台管理地址。');
    return url.href;
  }

  function state(projectId: string, tab?: BrowserTab): void {
    const window = host.getWindow();
    if (!window || window.isDestroyed() || window.webContents.isDestroyed() || host.isStopping())
      return;
    if (tab && (!ownsTab(tab) || tab.projectId !== projectId)) return;
    for (const item of store.visibleTabs) {
      if (item.projectId !== projectId || !ownsTab(item)) continue;
      const observe = Boolean(
        store.publishedLayout?.slots &&
        store.publishedLayout.slots.length > 1 &&
        !store.human.has(item.id),
      );
      if (item.observingWheel === observe) continue;
      item.observingWheel = observe;
      item.view.webContents.send?.('preview:observe', observe);
    }
    const active = current(projectId);
    const contents = active?.view.webContents;
    const currentUrl = contents?.getURL() || '';
    const payload = desktopBrowserStateSchema.parse({
      projectId,
      tabs: projectTabs(projectId).map(({ id, view }) => ({
        id,
        title: view.webContents.getTitle(),
        url: view.webContents.getURL(),
        control: store.human.has(id),
      })),
      activeTabId: active?.id ?? null,
      agentTabId: store.agentTarget.get(projectId) ?? null,
      transferring: active ? store.transferring.has(active.id) : false,
      url: desktopBrowserUrlSchema.safeParse(currentUrl).success ? currentUrl : '',
      title: contents?.getTitle() || '',
      control: active ? store.human.has(active.id) : false,
      busy: projectTabs(projectId).some((entry) => entry.busy),
      downloads: downloads.list(projectId),
      downloadDirectory: downloads.directory(),
    });
    window.webContents.send(desktopBrowserChannels.state, payload);
  }

  function getTab(
    projectId: string,
    target: 'visible' | 'agent' = 'visible',
    loadDefaultUrl = false,
  ): BrowserTab {
    const pinned =
      target === 'agent' ? store.tabs.get(store.agentTarget.get(projectId) ?? '') : undefined;
    const tab = pinned ?? current(projectId) ?? createTab(projectId, { loadDefaultUrl });
    if (target === 'agent') store.agentTarget.set(projectId, tab.id);
    tabContents(tab);
    return tab;
  }

  function resolveControlTab(projectId: string, tabId?: string): BrowserTab {
    if (tabId) {
      const target = store.tabs.get(tabId);
      if (!target || target.projectId !== projectId) {
        throw new Error('该标签不属于当前项目。');
      }
      tabContents(target);
      return target;
    }
    return getTab(projectId);
  }

  async function loadTab(tab: BrowserTab, url: string, options?: Electron.LoadURLOptions) {
    if (tab.extensionsReady) await tab.extensionsReady;
    return tabContents(tab).loadURL(siteUrl(url), options);
  }

  function removeTab(tab: BrowserTab, error?: Error): void {
    if (store.tabs.get(tab.id) !== tab) return;
    const { projectId } = tab;
    store.tabs.delete(tab.id);
    store.human.delete(tab.id);
    store.transferring.delete(tab.id);
    if (store.publishedLayout?.projectId === projectId && store.publishedLayout.slots) {
      const remainingSlots = store.publishedLayout.slots.filter((slot) => slot.tabId !== tab.id);
      store.publishedLayout =
        remainingSlots.length >= 2
          ? { projectId, bounds: store.publishedLayout.bounds, slots: remainingSlots }
          : { projectId, bounds: store.publishedLayout.bounds };
    }
    tab.operation?.retire(error);
    tab.operation?.abort.abort();
    if (store.visibleTabs.has(tab)) detachTabView(ops, tab);
    if (store.agentTarget.get(projectId) === tab.id) store.agentTarget.delete(projectId);
    if (store.selected.get(projectId) === tab.id) {
      const replacement = projectTabs(projectId)[0];
      if (replacement) store.selected.set(projectId, replacement.id);
      else store.selected.delete(projectId);
    }
    if (!tab.view.webContents.isDestroyed())
      tab.view.webContents.close({ waitForBeforeUnload: false });
  }

  function replaceTab(tab: BrowserTab, error?: Error): void {
    const { projectId } = tab;
    const wasSelected = store.selected.get(projectId) === tab.id;
    const wasAgentTarget = store.agentTarget.get(projectId) === tab.id;
    removeTab(tab, error);
    if (
      host.isStopping() ||
      host.getWindow()?.isDestroyed() !== false ||
      isProjectDisabled(projectId)
    )
      return;
    const replacement = createTab(projectId);
    if (wasSelected) store.selected.set(projectId, replacement.id);
    if (wasAgentTarget) store.agentTarget.set(projectId, replacement.id);
    repaint(projectId);
  }

  function repaint(projectId: string): void {
    if (store.publishedLayout?.projectId === projectId) show(store.publishedLayout);
    state(projectId);
  }

  async function takeControl(projectId: string, tabId?: string): Promise<BrowserTab> {
    if (isProjectDisabled(projectId)) throw createPluginDisabledError();
    const target = resolveControlTab(projectId, tabId);
    if (store.transferring.has(target.id)) throw new Error('正在交接浏览器控制权。');
    const origin = host.getOrigin();
    const guardKey = Symbol('takeControl');
    const guard = { projectId, invalidated: false };
    store.activeDisposalGuards.set(guardKey, guard);
    try {
      store.transferring.add(target.id);
      state(projectId);
      const operation = target.operation;
      if (operation) {
        operation.abort.abort();
        await operation.done;
      }
      if (guard.invalidated || isProjectDisabled(projectId)) {
        throw createPluginDisabledError();
      }
      if (!origin || origin !== host.getOrigin()) throw new Error('工作台连接已更新。');
      if (!ownsTab(target)) throw new Error('旧标签已隔离，先确认网页操作结果。');
      store.human.add(target.id);
      target.allowedOrigins = undefined;
      if (store.visibleTabs.has(target)) target.view.webContents.focus();
      return target;
    } finally {
      store.activeDisposalGuards.delete(guardKey);
      store.transferring.delete(target.id);
      if (!guard.invalidated && !isProjectDisabled(projectId)) repaint(projectId);
    }
  }

  function createTab(projectId: string, options?: { loadDefaultUrl?: boolean }): BrowserTab {
    return createBrowserTab(ops, projectId, options);
  }

  function show(layout: DesktopBrowserLayout): void {
    showBrowserLayout(ops, layout);
  }

  const ops: BrowserControllerOps = {
    host,
    runtime,
    store,
    downloads,
    createPluginDisabledError,
    isProjectDisabled,
    projectTabs,
    current,
    hostWindow,
    ownsTab,
    tabContents,
    siteUrl,
    state,
    getTab,
    resolveControlTab,
    loadTab,
    createTab,
    show,
    removeTab,
    replaceTab,
    repaint,
    takeControl,
  };

  function setPluginPolicy(policy: {
    globalEnabled: boolean;
    byProject: Record<string, boolean>;
  }): void {
    pluginGlobalEnabled = policy.globalEnabled;
    pluginByProject.clear();
    for (const [projectId, enabled] of Object.entries(policy.byProject)) {
      pluginByProject.set(projectId, enabled);
    }
  }

  function disposeByScope(scope?: { projectId?: string; excludeProjectIds?: string[] }): number {
    const excluded = scope?.excludeProjectIds ? new Set(scope.excludeProjectIds) : undefined;
    const matches = (projectId: string): boolean => {
      if (scope?.projectId) return projectId === scope.projectId;
      if (excluded && excluded.size > 0) return !excluded.has(projectId);
      return true;
    };
    for (const guard of store.activeDisposalGuards.values()) {
      if (matches(guard.projectId)) guard.invalidated = true;
    }

    downloads.disposeByScope(matches);
    if (store.publishedLayout && matches(store.publishedLayout.projectId)) {
      store.publishedLayout = undefined;
    }

    const affectedProjects = new Set<string>();
    const matchingTabs = [...store.tabs.values()].filter((tab) => matches(tab.projectId));
    const disabledError = createPluginDisabledError();
    for (const tab of matchingTabs) {
      affectedProjects.add(tab.projectId);
      removeTab(tab, disabledError);
    }
    for (const projectId of [...store.selected.keys()]) {
      if (matches(projectId)) {
        store.selected.delete(projectId);
        affectedProjects.add(projectId);
      }
    }
    for (const projectId of [...store.agentTarget.keys()]) {
      if (matches(projectId)) {
        store.agentTarget.delete(projectId);
        affectedProjects.add(projectId);
      }
    }
    for (const projectId of affectedProjects) {
      state(projectId);
    }
    return matchingTabs.length;
  }

  function reset(): void {
    for (const guard of store.activeDisposalGuards.values()) {
      guard.invalidated = true;
    }
    downloads.reset();
    store.publishedLayout = undefined;
    hideVisibleTabs(ops);
    for (const tab of store.tabs.values()) removeTab(tab);
    store.selected.clear();
    store.agentTarget.clear();
    store.human.clear();
    store.transferring.clear();
  }

  function cancel(callId: string): void {
    for (const tab of store.tabs.values()) {
      if (tab.operation?.id === callId) tab.operation.abort.abort();
    }
  }

  return {
    bindIpc: () => bindControllerIpc(ops),
    runTool: (request: DesktopBrowserCall): Promise<BrowserToolResult> =>
      runControllerTool(ops, request),
    setPluginPolicy,
    disposeByScope,
    reset,
    cancel,
    blocksDevelopmentRestart: () =>
      store.human.size > 0 ||
      store.transferring.size > 0 ||
      [...store.tabs.values()].some((tab) => tab.busy),
  };
}
