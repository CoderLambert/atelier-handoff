/**
 * @file 负责创建并初始化原生浏览器标签页（WebContentsView）及其安全事件守卫。
 * @implementation 配置隔离分区、输入门控及导航白名单，报告被拦下的主框架 Gemini 验证跳转。
 * @updated 2027-01-01T21:54:24+08:00
 */
import type { Event } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { tryParseUrl } from '#shared/security/url-guard.js';
import {
  desktopBrowserDefaultUrl,
  desktopBrowserProjectIdSchema,
} from '#shared/desktop/browser.js';
import { createRendererGoneError } from '../operation-lifecycle.mjs';
import {
  defaultOffscreenBrowserBounds,
  type BrowserControllerOps,
  type BrowserTab,
} from './types.mjs';

export function createBrowserTab(
  ops: BrowserControllerOps,
  projectId: string,
  options?: { loadDefaultUrl?: boolean },
): BrowserTab {
  const { host, runtime, store, downloads } = ops;
  desktopBrowserProjectIdSchema.parse(projectId);
  if (ops.isProjectDisabled(projectId)) throw ops.createPluginDisabledError();
  const owner = ops.hostWindow();
  if (store.tabs.size >= 16 || ops.projectTabs(projectId).length >= 8)
    throw new Error('浏览器标签已达上限，请关闭不再使用的标签。');
  const partition = createHash('sha256').update(projectId).digest('hex').slice(0, 24);
  const view = new runtime.WebContentsView({
    webPreferences: {
      partition: `persist:atelier-browser-${partition}`,
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  // Preset a non-zero offscreen viewport so unmounted background tabs produce valid screenshots and layout quads.
  view.setBounds({ ...defaultOffscreenBrowserBounds });
  const tab: BrowserTab = {
    id: randomUUID(),
    projectId,
    owner,
    view,
    busy: false,
    refs: new Map(),
  };
  store.tabs.set(tab.id, tab);
  if (!ops.current(projectId)) store.selected.set(projectId, tab.id);
  const wc = view.webContents;
  if (typeof wc.setBackgroundThrottling === 'function') {
    wc.setBackgroundThrottling(false);
  }
  store.contentsOwners.set(wc, tab);
  wc.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  wc.session.setPermissionCheckHandler(() => false);
  downloads.observe(wc.session);
  tab.extensionsReady = host.attachExtensions?.(projectId, wc.session);
  wc.setWindowOpenHandler((details) => {
    const humanAllowed = store.visibleTabs.has(tab) && store.human.has(tab.id) && !details.features;
    const agentAllowed =
      !store.human.has(tab.id) && store.agentTarget.get(projectId) === tab.id && tab.busy;
    if (
      ops.ownsTab(tab) &&
      (humanAllowed || agentAllowed) &&
      !details.postBody &&
      ['default', 'foreground-tab', 'background-tab'].includes(details.disposition)
    ) {
      const restrictedOrigins = agentAllowed ? tab.allowedOrigins : undefined;
      // Keep the initiating view alive while Chromium handles an attachment or navigation.
      queueMicrotask(() => {
        try {
          if (!ops.ownsTab(tab)) return;
          const destination = ops.siteUrl(details.url);
          const origins =
            restrictedOrigins ?? (!store.human.has(tab.id) ? tab.allowedOrigins : undefined);
          const fallbackOrigin = tryParseUrl(wc.getURL())?.origin;
          const allowed = origins ?? (fallbackOrigin ? [fallbackOrigin] : []);
          if (agentAllowed && !allowed.includes(new URL(destination).origin)) return;
          void ops
            .loadTab(tab, destination, { httpReferrer: details.referrer })
            .catch(() => ops.state(projectId, tab));
        } catch {
          ops.state(projectId, tab);
        }
      });
    }
    return { action: 'deny' };
  });
  wc.on('will-attach-webview', (event) => event.preventDefault());
  wc.on('before-input-event', (event, input) => {
    if (ops.ownsTab(tab)) {
      if (tab.expectedKey?.(input)) {
        tab.expectedKey = undefined;
        return;
      }
      if (store.human.has(tab.id) && store.visibleTabs.has(tab)) {
        if (!store.transferring.has(tab.id) && wc.isFocused()) host.onShortcutInput?.(event, input);
        return;
      }
    }
    event.preventDefault();
  });
  wc.on('before-mouse-event', (event, input) => {
    if (ops.ownsTab(tab)) {
      if (store.human.has(tab.id) && store.visibleTabs.has(tab)) return;
      if (tab.expectedMouse?.(input)) {
        tab.expectedMouse = undefined;
        return;
      }
    }
    event.preventDefault();
  });
  const guard = (event: Event, url: string, isRedirectingMainFrame = false) => {
    try {
      if (!ops.ownsTab(tab)) throw new Error('浏览器视图已失效。');
      const destination = new URL(ops.siteUrl(url));
      if (
        !store.human.has(tab.id) &&
        tab.allowedOrigins &&
        !tab.allowedOrigins.includes(destination.origin)
      ) {
        event.preventDefault();
        if (
          isRedirectingMainFrame &&
          destination.protocol === 'https:' &&
          (destination.origin === 'https://www.google.com' ||
            destination.origin === 'https://google.com') &&
          !destination.username &&
          !destination.password &&
          destination.pathname.startsWith('/sorry/')
        ) {
          tab.onGeminiVerificationRequired?.();
        }
      }
    } catch {
      event.preventDefault();
    }
  };
  wc.on('will-navigate', (event, url) => guard(event, url));
  wc.on('will-redirect', (event, url, _isInPlace, isMainFrame) =>
    guard(event, url, event.isMainFrame ?? isMainFrame),
  );
  wc.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) tab.refs.clear();
  });
  wc.on('did-navigate', () => ops.state(projectId, tab));
  wc.on('did-navigate-in-page', () => ops.state(projectId, tab));
  wc.on('page-title-updated', () => ops.state(projectId, tab));
  wc.on('did-finish-load', () => ops.state(projectId, tab));
  wc.on('render-process-gone', () => {
    tab.refs.clear();
    if (tab.operation && ops.ownsTab(tab)) ops.replaceTab(tab, createRendererGoneError());
  });
  wc.on('destroyed', () => {
    store.contentsOwners.delete(wc);
    ops.removeTab(tab);
  });
  if (options?.loadDefaultUrl) {
    queueMicrotask(() => {
      if (!ops.ownsTab(tab)) return;
      try {
        const destination = ops.siteUrl(desktopBrowserDefaultUrl);
        void ops.loadTab(tab, destination).catch(() => ops.state(projectId, tab));
      } catch {
        ops.state(projectId, tab);
      }
    });
  }
  return tab;
}
