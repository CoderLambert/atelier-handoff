/**
 * @file 实现项目原生浏览器控制器的纯运行时核心逻辑（按 tabId 隔离控制权与后台离屏视口）。
 * @implementation 通过依赖注入解耦 Electron 原生 API，支持按 tabId 独立人工接管/交还、后台非零初始离屏尺寸、关闭后台节流与单测直接覆盖。
 * @updated 2026-12-25T23:58:00-06:00
 */
import type {
  BrowserWindow,
  Event,
  Input,
  IpcMainEvent,
  IpcMainInvokeEvent,
  MouseInputEvent,
  Session,
  WebContents,
  WebContentsView,
} from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import { isWorkbenchAdminTarget, tryParseUrl } from '#shared/security/url-guard.js';
import {
  desktopBrowserChannels,
  desktopBrowserCommandSchema,
  desktopBrowserDefaultUrl,
  desktopBrowserLayoutSchema,
  desktopBrowserProjectIdSchema,
  desktopBrowserReadDownloadSchema,
  desktopBrowserStateSchema,
  desktopBrowserTimeoutMs,
  desktopBrowserUrlSchema,
  isDesktopBrowserReadOnlyTool,
  type DesktopBrowserCall,
  type DesktopBrowserDownload,
  type DesktopBrowserDownloadPreview,
  type DesktopBrowserLayout,
} from '#shared/desktop/browser.js';
import type { BrowserRefTarget, PendingBrowserDialog } from './cdp-driver.mjs';
import {
  createRendererGoneError,
  runBrowserOperation,
  type BrowserOperationHandle,
} from './operation-lifecycle.mjs';
import { executeBrowserTool, type BrowserToolResult } from './tool-executor.mjs';

export const defaultOffscreenBrowserBounds = { x: 0, y: 0, width: 1280, height: 800 } as const;

export interface BrowserHost {
  getWindow(): BrowserWindow | undefined;
  getOrigin(): string | undefined;
  isStopping(): boolean;
  isTrustedSender?: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  onShortcutInput?(event: Event, input: Input): void;
  attachExtensions?(projectId: string, session: Session): Promise<void> | undefined;
}

export interface BrowserDownloadsAdapter {
  observe(session: Session): void;
  list(projectId: string): DesktopBrowserDownload[];
  directory(): string;
  read(projectId: string, downloadId: string): Promise<DesktopBrowserDownloadPreview>;
  cancel(projectId: string, downloadId: string): void;
  reveal(projectId: string, downloadId: string): Promise<void>;
  openFile(projectId: string, downloadId: string): Promise<void>;
  openDirectory(): Promise<void>;
  disposeByScope(matches: (projectId: string) => boolean): void;
  reset(): void;
}

export interface BrowserControllerRuntime {
  BrowserWindow: {
    fromWebContents(contents: WebContents): BrowserWindow | null;
  };
  WebContentsView: new (
    options: ConstructorParameters<typeof WebContentsView>[0],
  ) => WebContentsView;
  ipcMain: {
    on(channel: string, listener: (event: IpcMainEvent, value: unknown) => void): unknown;
    removeListener(
      channel: string,
      listener: (event: IpcMainEvent, value: unknown) => void,
    ): unknown;
    handle(
      channel: string,
      listener: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown> | unknown,
    ): unknown;
    removeHandler(channel: string): unknown;
  };
  shell: {
    openExternal(url: string): Promise<void>;
  };
  createDownloads: (
    onChange: (projectId: string) => void,
    resolveOrigin: (
      contents: WebContents,
      url: string,
    ) =>
      | {
          projectId: string;
          findLinkTitle(originalUrl: string): Promise<string | undefined>;
        }
      | undefined,
  ) => BrowserDownloadsAdapter;
}

export function createBrowserControllerCore(host: BrowserHost, runtime: BrowserControllerRuntime) {
  interface BrowserTab {
    id: string;
    projectId: string;
    owner: BrowserWindow;
    view: WebContentsView;
    busy: boolean;
    refs: Map<string, BrowserRefTarget>;
    operation?: BrowserOperationHandle;
    allowedOrigins?: string[];
    expectedKey?: (input: Input) => boolean;
    expectedMouse?: (input: MouseInputEvent) => boolean;
    cdpBound?: boolean;
    pageEnabled?: boolean;
    pendingDialog?: PendingBrowserDialog;
    onDialogOpened?: (dialog: PendingBrowserDialog) => void;
    extensionsReady?: Promise<void>;
  }

  const visibleTabs = new Set<BrowserTab>();
  let publishedLayout: DesktopBrowserLayout | undefined;
  let generation = 0;
  const activeDisposalGuards = new Map<symbol, { projectId: string; invalidated: boolean }>();
  let pluginGlobalEnabled = true;
  const pluginByProject = new Map<string, boolean>();
  const createPluginDisabledError = () =>
    new AppError('PLUGIN_DISABLED', '内置浏览器插件已停用。', 403);
  const isProjectDisabled = (projectId: string): boolean => {
    const override = pluginByProject.get(projectId);
    return override !== undefined ? !override : !pluginGlobalEnabled;
  };
  const selected = new Map<string, string>();
  const agentTarget = new Map<string, string>();
  // Keyed by tabId so taking manual control of one tab never blocks sibling tabs in the same project.
  const human = new Set<string>();
  const transferring = new Set<string>();
  const tabs = new Map<string, BrowserTab>();
  const contentsOwners = new WeakMap<WebContents, BrowserTab>();

  const projectTabs = (projectId: string) =>
    [...tabs.values()].filter((tab) => tab.projectId === projectId);
  const current = (projectId: string) => tabs.get(selected.get(projectId) ?? '');

  const downloads = runtime.createDownloads(state, (contents, url) => {
    const tab = contentsOwners.get(contents);
    if (!tab || !ownsTab(tab) || !human.has(tab.id)) return undefined;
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
      tabs.get(tab.id) !== tab ||
      tab.view.webContents.isDestroyed() ||
      contentsOwners.get(tab.view.webContents) !== tab
    )
      return false;
    const attachedOwner = runtime.BrowserWindow.fromWebContents(tab.view.webContents);
    return (
      (!attachedOwner || attachedOwner === tab.owner) &&
      (!visibleTabs.has(tab) || tab.owner.contentView.children.includes(tab.view))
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
    const active = current(projectId);
    const contents = active?.view.webContents;
    const currentUrl = contents?.getURL() || '';
    const payload = desktopBrowserStateSchema.parse({
      projectId,
      tabs: projectTabs(projectId).map(({ id, view }) => ({
        id,
        title: view.webContents.getTitle(),
        url: view.webContents.getURL(),
        control: human.has(id),
      })),
      activeTabId: active?.id ?? null,
      agentTabId: agentTarget.get(projectId) ?? null,
      transferring: active ? transferring.has(active.id) : false,
      url: desktopBrowserUrlSchema.safeParse(currentUrl).success ? currentUrl : '',
      title: contents?.getTitle() || '',
      control: active ? human.has(active.id) : false,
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
    const pinned = target === 'agent' ? tabs.get(agentTarget.get(projectId) ?? '') : undefined;
    const tab = pinned ?? current(projectId) ?? createTab(projectId, { loadDefaultUrl });
    if (target === 'agent') agentTarget.set(projectId, tab.id);
    tabContents(tab);
    return tab;
  }

  function resolveControlTab(projectId: string, tabId?: string): BrowserTab {
    if (tabId) {
      const target = tabs.get(tabId);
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

  function createTab(projectId: string, options?: { loadDefaultUrl?: boolean }): BrowserTab {
    desktopBrowserProjectIdSchema.parse(projectId);
    if (isProjectDisabled(projectId)) throw createPluginDisabledError();
    const owner = hostWindow();
    if (tabs.size >= 16 || projectTabs(projectId).length >= 8)
      throw new Error('浏览器标签已达上限，请关闭不再使用的标签。');
    const partition = createHash('sha256').update(projectId).digest('hex').slice(0, 24);
    const view = new runtime.WebContentsView({
      webPreferences: {
        partition: `persist:atelier-browser-${partition}`,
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
    tabs.set(tab.id, tab);
    if (!current(projectId)) selected.set(projectId, tab.id);
    const wc = view.webContents;
    if (typeof wc.setBackgroundThrottling === 'function') {
      wc.setBackgroundThrottling(false);
    }
    contentsOwners.set(wc, tab);
    wc.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    wc.session.setPermissionCheckHandler(() => false);
    downloads.observe(wc.session);
    tab.extensionsReady = host.attachExtensions?.(projectId, wc.session);
    wc.setWindowOpenHandler((details) => {
      const humanAllowed = visibleTabs.has(tab) && human.has(tab.id) && !details.features;
      const agentAllowed = !human.has(tab.id) && agentTarget.get(projectId) === tab.id && tab.busy;
      if (
        ownsTab(tab) &&
        (humanAllowed || agentAllowed) &&
        !details.postBody &&
        ['default', 'foreground-tab', 'background-tab'].includes(details.disposition)
      ) {
        const restrictedOrigins = agentAllowed ? tab.allowedOrigins : undefined;
        // Keep the initiating view alive while Chromium handles an attachment or navigation.
        queueMicrotask(() => {
          try {
            if (!ownsTab(tab)) return;
            const destination = siteUrl(details.url);
            const origins =
              restrictedOrigins ?? (!human.has(tab.id) ? tab.allowedOrigins : undefined);
            const fallbackOrigin = tryParseUrl(wc.getURL())?.origin;
            const allowed = origins ?? (fallbackOrigin ? [fallbackOrigin] : []);
            if (agentAllowed && !allowed.includes(new URL(destination).origin)) return;
            void loadTab(tab, destination, { httpReferrer: details.referrer }).catch(() =>
              state(projectId, tab),
            );
          } catch {
            state(projectId, tab);
          }
        });
      }
      return { action: 'deny' };
    });
    wc.on('will-attach-webview', (event) => event.preventDefault());
    wc.on('before-input-event', (event, input) => {
      if (ownsTab(tab)) {
        if (tab.expectedKey?.(input)) {
          tab.expectedKey = undefined;
          return;
        }
        if (human.has(tab.id) && visibleTabs.has(tab)) {
          if (!transferring.has(tab.id) && wc.isFocused()) host.onShortcutInput?.(event, input);
          return;
        }
      }
      event.preventDefault();
    });
    wc.on('before-mouse-event', (event, input) => {
      if (ownsTab(tab)) {
        if (human.has(tab.id) && visibleTabs.has(tab)) return;
        if (tab.expectedMouse?.(input)) {
          tab.expectedMouse = undefined;
          return;
        }
      }
      event.preventDefault();
    });
    const guard = (event: Event, url: string) => {
      try {
        if (!ownsTab(tab)) throw new Error('浏览器视图已失效。');
        const destination = siteUrl(url);
        if (
          !human.has(tab.id) &&
          tab.allowedOrigins &&
          !tab.allowedOrigins.includes(new URL(destination).origin)
        )
          event.preventDefault();
      } catch {
        event.preventDefault();
      }
    };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    wc.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) tab.refs.clear();
    });
    wc.on('did-navigate', () => state(projectId, tab));
    wc.on('did-navigate-in-page', () => state(projectId, tab));
    wc.on('page-title-updated', () => state(projectId, tab));
    wc.on('did-finish-load', () => state(projectId, tab));
    wc.on('render-process-gone', () => {
      tab.refs.clear();
      if (tab.operation && ownsTab(tab)) replaceTab(tab, createRendererGoneError());
    });
    wc.on('destroyed', () => {
      contentsOwners.delete(wc);
      removeTab(tab);
    });
    if (options?.loadDefaultUrl) {
      queueMicrotask(() => {
        if (!ownsTab(tab)) return;
        try {
          const destination = siteUrl(desktopBrowserDefaultUrl);
          void loadTab(tab, destination).catch(() => state(projectId, tab));
        } catch {
          state(projectId, tab);
        }
      });
    }
    return tab;
  }

  function detachTabView(tab: BrowserTab): void {
    if (!visibleTabs.delete(tab)) return;
    if (!tab.owner.isDestroyed() && tab.owner.contentView.children.includes(tab.view)) {
      const contents = tab.view.webContents;
      const returnFocus = tab.owner.isFocused() && !contents.isDestroyed() && contents.isFocused();
      tab.owner.contentView.removeChildView(tab.view);
      if (returnFocus && !tab.owner.webContents.isDestroyed()) tab.owner.webContents.focus();
    }
  }

  function hideVisible(projectId?: string): void {
    for (const tab of [...visibleTabs]) {
      if (projectId === undefined || tab.projectId === projectId) {
        detachTabView(tab);
      }
    }
  }

  function clipSlotBounds(
    rect: NonNullable<DesktopBrowserLayout['bounds']>,
    zoom: number,
    clip: { x: number; y: number; width: number; height: number },
  ): { x: number; y: number; width: number; height: number } | undefined {
    const x = Math.max(clip.x, Math.round(rect.x * zoom));
    const y = Math.max(clip.y, Math.round(rect.y * zoom));
    const right = Math.min(clip.x + clip.width, Math.round((rect.x + rect.width) * zoom));
    const bottom = Math.min(clip.y + clip.height, Math.round((rect.y + rect.height) * zoom));
    const w = right - x;
    const h = bottom - y;
    if (w < 1 || h < 1) return undefined;
    return { x, y, width: w, height: h };
  }

  function show({ projectId, bounds, slots }: DesktopBrowserLayout): void {
    const owner = hostWindow();
    if (isProjectDisabled(projectId)) {
      if (publishedLayout?.projectId === projectId) publishedLayout = undefined;
      hideVisible(projectId);
      return;
    }
    publishedLayout = bounds
      ? { projectId, bounds, ...(slots !== undefined ? { slots } : {}) }
      : publishedLayout?.projectId === projectId
        ? undefined
        : publishedLayout;
    if (!bounds) {
      hideVisible(projectId);
      return;
    }
    const [width, height] = owner.getContentSize();
    if (width === undefined || height === undefined) throw new Error('工作台窗口尺寸无效。');
    // Renderer rectangles use CSS pixels. Native views use the host's unzoomed coordinates.
    const zoom = owner.webContents.getZoomFactor();
    const containerRect = clipSlotBounds(bounds, zoom, { x: 0, y: 0, width, height });
    if (!containerRect) {
      hideVisible(projectId);
      return;
    }

    if (slots !== undefined) {
      const seen = new Set<string>();
      const validSlots: typeof slots = [];
      const targets: Array<{
        tab: BrowserTab;
        rect: { x: number; y: number; width: number; height: number };
      }> = [];
      for (const slot of slots) {
        if (seen.has(slot.tabId)) continue;
        const tab = tabs.get(slot.tabId);
        if (!tab || tab.projectId !== projectId || !ownsTab(tab)) continue;
        const clipped = clipSlotBounds(slot.bounds, zoom, containerRect);
        if (!clipped) continue;
        seen.add(slot.tabId);
        validSlots.push(slot);
        targets.push({ tab, rect: clipped });
      }
      if (slots.length > 0 && validSlots.length < 2) {
        if (publishedLayout?.projectId === projectId) {
          publishedLayout = { projectId, bounds };
        }
        if (validSlots.length === 1 && targets[0]) {
          const single = targets[0].tab;
          for (const existing of [...visibleTabs]) {
            if (existing !== single) detachTabView(existing);
          }
          if (!visibleTabs.has(single)) {
            owner.contentView.addChildView(single.view);
            visibleTabs.add(single);
            state(projectId, single);
          }
          single.view.setBounds(containerRect);
          return;
        }
        hideVisible(projectId);
        return;
      }
      if (publishedLayout?.projectId === projectId && validSlots.length !== slots.length) {
        publishedLayout = { projectId, bounds, slots: validSlots };
      }
      const targetTabs = new Set(targets.map((item) => item.tab));
      for (const existing of [...visibleTabs]) {
        if (!targetTabs.has(existing)) detachTabView(existing);
      }
      let mountedAny = false;
      for (const { tab, rect } of targets) {
        if (!ownsTab(tab)) continue;
        if (!visibleTabs.has(tab)) {
          owner.contentView.addChildView(tab.view);
          visibleTabs.add(tab);
          mountedAny = true;
        }
        tab.view.setBounds(rect);
      }
      if (mountedAny) state(projectId);
      return;
    }

    const tab = getTab(projectId, 'visible', true);
    for (const existing of [...visibleTabs]) {
      if (existing !== tab) detachTabView(existing);
    }
    tabContents(tab);
    if (!visibleTabs.has(tab)) {
      owner.contentView.addChildView(tab.view);
      visibleTabs.add(tab);
      state(projectId, tab);
    }
    tab.view.setBounds(containerRect);
  }

  function removeTab(tab: BrowserTab, error?: Error): void {
    if (tabs.get(tab.id) !== tab) return;
    const { projectId } = tab;
    tabs.delete(tab.id);
    human.delete(tab.id);
    transferring.delete(tab.id);
    if (publishedLayout?.projectId === projectId && publishedLayout.slots) {
      const remainingSlots = publishedLayout.slots.filter((slot) => slot.tabId !== tab.id);
      publishedLayout =
        remainingSlots.length >= 2
          ? { projectId, bounds: publishedLayout.bounds, slots: remainingSlots }
          : { projectId, bounds: publishedLayout.bounds };
    }
    tab.operation?.retire(error);
    tab.operation?.abort.abort();
    if (visibleTabs.has(tab)) detachTabView(tab);
    if (agentTarget.get(projectId) === tab.id) agentTarget.delete(projectId);
    if (selected.get(projectId) === tab.id) {
      const replacement = projectTabs(projectId)[0];
      if (replacement) selected.set(projectId, replacement.id);
      else selected.delete(projectId);
    }
    if (!tab.view.webContents.isDestroyed())
      tab.view.webContents.close({ waitForBeforeUnload: false });
  }

  function replaceTab(tab: BrowserTab, error?: Error): void {
    const { projectId } = tab;
    const wasSelected = selected.get(projectId) === tab.id;
    const wasAgentTarget = agentTarget.get(projectId) === tab.id;
    removeTab(tab, error);
    if (
      host.isStopping() ||
      host.getWindow()?.isDestroyed() !== false ||
      isProjectDisabled(projectId)
    )
      return;
    const replacement = createTab(projectId);
    if (wasSelected) selected.set(projectId, replacement.id);
    if (wasAgentTarget) agentTarget.set(projectId, replacement.id);
    repaint(projectId);
  }

  function repaint(projectId: string): void {
    if (publishedLayout?.projectId === projectId) show(publishedLayout);
    state(projectId);
  }

  async function takeControl(projectId: string, tabId?: string): Promise<BrowserTab> {
    if (isProjectDisabled(projectId)) throw createPluginDisabledError();
    const target = resolveControlTab(projectId, tabId);
    if (transferring.has(target.id)) throw new Error('正在交接浏览器控制权。');
    const origin = host.getOrigin();
    const guardKey = Symbol('takeControl');
    const guard = { projectId, invalidated: false };
    activeDisposalGuards.set(guardKey, guard);
    try {
      transferring.add(target.id);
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
      human.add(target.id);
      target.allowedOrigins = undefined;
      if (visibleTabs.has(target)) target.view.webContents.focus();
      return target;
    } finally {
      activeDisposalGuards.delete(guardKey);
      transferring.delete(target.id);
      if (!guard.invalidated && !isProjectDisabled(projectId)) repaint(projectId);
    }
  }

  function defaultTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    const origin = host.getOrigin();
    const window = host.getWindow();
    if (
      !window ||
      window.isDestroyed() ||
      window.webContents.isDestroyed() ||
      !origin ||
      host.isStopping()
    )
      return false;
    const frame = event.senderFrame;
    return (
      event.sender === window.webContents &&
      frame !== null &&
      frame === window.webContents.mainFrame &&
      frame.origin === origin
    );
  }

  const isTrustedSender = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    host.isTrustedSender ? host.isTrustedSender(event) : defaultTrustedSender(event);

  function bindIpc(): () => void {
    const onLayout = (event: IpcMainEvent, value: unknown) => {
      if (!isTrustedSender(event)) return;
      const request = desktopBrowserLayoutSchema.safeParse(value);
      if (!request.success) return;
      try {
        show(request.data);
      } catch {
        state(request.data.projectId);
      }
    };

    runtime.ipcMain.on(desktopBrowserChannels.layout, onLayout);

    runtime.ipcMain.handle(desktopBrowserChannels.readDownload, async (event, value: unknown) => {
      if (!isTrustedSender(event)) throw new Error('下载读取来源无效。');
      const { projectId, downloadId } = desktopBrowserReadDownloadSchema.parse(value);
      return downloads.read(projectId, downloadId);
    });

    runtime.ipcMain.handle(
      desktopBrowserChannels.command,
      async (event, value: unknown): Promise<void> => {
        if (!isTrustedSender(event)) throw new Error('浏览器控制来源无效。');
        const request = desktopBrowserCommandSchema.parse(value);
        const { projectId, action } = request;
        if (action === 'state') {
          state(projectId);
          return;
        }
        if (request.action === 'open-download-directory') {
          await downloads.openDirectory();
          return;
        }
        if (request.action === 'open-download') {
          await downloads.openFile(projectId, request.downloadId);
          return;
        }
        if (request.action === 'cancel-download' || request.action === 'reveal-download') {
          if (request.action === 'cancel-download') downloads.cancel(projectId, request.downloadId);
          else await downloads.reveal(projectId, request.downloadId);
          return;
        }
        if (request.action === 'open-external') {
          await runtime.shell.openExternal(siteUrl(request.url));
          return;
        }
        if (isProjectDisabled(projectId)) throw createPluginDisabledError();
        if (request.action === 'open-tab') {
          const destination = siteUrl(request.url);
          const guardKey = Symbol('openTab');
          const guard = { projectId, invalidated: false };
          activeDisposalGuards.set(guardKey, guard);
          try {
            const opened = createTab(projectId);
            try {
              if (!human.has(opened.id)) await takeControl(projectId, opened.id);
            } catch (error) {
              removeTab(opened);
              if (!isProjectDisabled(projectId) && !guard.invalidated) repaint(projectId);
              throw error;
            }
            if (guard.invalidated || isProjectDisabled(projectId) || !ownsTab(opened)) {
              removeTab(opened);
              throw createPluginDisabledError();
            }
            selected.set(projectId, opened.id);
            repaint(projectId);
            await loadTab(opened, destination);
            return;
          } finally {
            activeDisposalGuards.delete(guardKey);
          }
        }
        if (request.action === 'new-tab') {
          selected.set(projectId, createTab(projectId, { loadDefaultUrl: true }).id);
          repaint(projectId);
          return;
        }
        if (request.action === 'select-tab' || request.action === 'close-tab') {
          const selectedTab = tabs.get(request.tabId);
          if (!selectedTab || selectedTab.projectId !== projectId)
            throw new Error('该标签不属于当前项目。');
          if (request.action === 'select-tab') selected.set(projectId, selectedTab.id);
          else removeTab(selectedTab);
          repaint(projectId);
          return;
        }
        if (request.action === 'take') {
          const taken = await takeControl(projectId, request.tabId);
          state(projectId, taken);
          return;
        }
        if (request.action === 'release') {
          const released = resolveControlTab(projectId, request.tabId);
          human.delete(released.id);
          const currentAgentId = agentTarget.get(projectId);
          const currentAgentTab = currentAgentId ? tabs.get(currentAgentId) : undefined;
          if (!currentAgentTab || !ownsTab(currentAgentTab) || currentAgentId === released.id) {
            agentTarget.set(projectId, released.id);
          }
          released.refs.clear();
          if (
            visibleTabs.has(released) &&
            !released.view.webContents.isDestroyed() &&
            released.view.webContents.isFocused()
          )
            hostWindow().webContents.focus();
          state(projectId, released);
          return;
        }
        const tab = getTab(projectId);
        const wc = tabContents(tab);
        if (request.action === 'navigate') {
          const destination = siteUrl(request.url);
          if (!human.has(tab.id)) await takeControl(projectId, tab.id);
          await loadTab(tab, destination);
        } else {
          if (!human.has(tab.id)) throw new Error('请先接管浏览器。');
          if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
          if (action === 'forward' && wc.navigationHistory.canGoForward())
            wc.navigationHistory.goForward();
          if (action === 'reload') wc.reload();
        }
        state(projectId, tab);
      },
    );

    return () => {
      runtime.ipcMain.removeListener(desktopBrowserChannels.layout, onLayout);
      runtime.ipcMain.removeHandler(desktopBrowserChannels.readDownload);
      runtime.ipcMain.removeHandler(desktopBrowserChannels.command);
    };
  }

  async function runTool(request: DesktopBrowserCall): Promise<BrowserToolResult> {
    const { projectId, allowedOrigins } = request;
    if (isProjectDisabled(projectId)) throw createPluginDisabledError();
    let tab: BrowserTab;
    if (request.name === 'browser_open_tab') {
      const destination = siteUrl(request.args.url);
      if (allowedOrigins && !allowedOrigins.includes(new URL(destination).origin))
        throw new Error('站点未在项目的浏览器授权范围内。');
      tab = createTab(projectId);
      if (request.args.activate !== false) {
        selected.set(projectId, tab.id);
        repaint(projectId);
      }
      agentTarget.set(projectId, tab.id);
    } else if (request.tabId) {
      const targeted = tabs.get(request.tabId);
      if (!targeted || targeted.projectId !== projectId) {
        throw new Error('该标签不属于当前项目。');
      }
      tab = targeted;
      tabContents(tab);
    } else {
      tab = getTab(projectId, 'agent');
    }
    if (human.has(tab.id) || transferring.has(tab.id)) throw new Error('浏览器由用户控制。');
    if (tab.busy) throw new Error('该浏览器标签正在处理上一条操作，请稍后重试。');
    const wc = tabContents(tab);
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
      canAct: () => ownsTab(tab),
      isRendererCrashed: () => ownsTab(tab) && wc.isCrashed(),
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
      onReplaceStuckTab: () => replaceTab(tab),
      onRendererCrashed: (error) => replaceTab(tab, error),
      onBeforeRun: () => state(projectId, tab),
      onFinally: () => {
        tab.operation = undefined;
        tab.busy = false;
        tab.onDialogOpened = undefined;
        state(projectId, tab);
      },
      execute: async (context) => {
        if (tab.extensionsReady) await context.waitForNative(tab.extensionsReady);
        context.signal.throwIfAborted();
        tabContents(tab);
        return executeBrowserTool({
          tab,
          wc,
          request,
          context,
          siteUrl,
          isVisible: () => visibleTabs.has(tab),
          assertOwned: () => {
            tabContents(tab);
          },
          nextRevision: () => ++generation,
        });
      },
    });
  }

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
    for (const guard of activeDisposalGuards.values()) {
      if (matches(guard.projectId)) guard.invalidated = true;
    }

    downloads.disposeByScope(matches);
    if (publishedLayout && matches(publishedLayout.projectId)) {
      publishedLayout = undefined;
    }

    const affectedProjects = new Set<string>();
    const matchingTabs = [...tabs.values()].filter((tab) => matches(tab.projectId));
    const disabledError = createPluginDisabledError();
    for (const tab of matchingTabs) {
      affectedProjects.add(tab.projectId);
      removeTab(tab, disabledError);
    }
    for (const projectId of [...selected.keys()]) {
      if (matches(projectId)) {
        selected.delete(projectId);
        affectedProjects.add(projectId);
      }
    }
    for (const projectId of [...agentTarget.keys()]) {
      if (matches(projectId)) {
        agentTarget.delete(projectId);
        affectedProjects.add(projectId);
      }
    }
    for (const projectId of affectedProjects) {
      state(projectId);
    }
    return matchingTabs.length;
  }

  function reset(): void {
    for (const guard of activeDisposalGuards.values()) {
      guard.invalidated = true;
    }
    downloads.reset();
    publishedLayout = undefined;
    hideVisible();
    for (const tab of tabs.values()) removeTab(tab);
    selected.clear();
    agentTarget.clear();
    human.clear();
    transferring.clear();
  }

  return {
    bindIpc,
    runTool,
    setPluginPolicy,
    disposeByScope,
    reset,
    cancel,
    blocksDevelopmentRestart: () =>
      human.size > 0 || transferring.size > 0 || [...tabs.values()].some((tab) => tab.busy),
  };

  function cancel(callId: string): void {
    for (const tab of tabs.values()) {
      if (tab.operation?.id === callId) tab.operation.abort.abort();
    }
  }
}
