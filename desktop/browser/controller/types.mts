/**
 * @file 定义原生浏览器控制器核心的公共契约与内部共享状态类型。
 * @implementation 集中维护 BrowserHost、BrowserDownloadsAdapter、BrowserControllerRuntime 与 BrowserTab/ControllerContext，供 controller 子模块共享而不产生循环依赖。
 * @updated 2027-01-01T21:54:24+08:00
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
import type {
  DesktopBrowserDownload,
  DesktopBrowserDownloadPreview,
  DesktopBrowserLayout,
} from '#shared/desktop/browser.js';
import type { BrowserRefTarget, PendingBrowserDialog } from '../cdp-driver.mjs';
import type { BrowserOperationHandle } from '../operation-lifecycle.mjs';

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

export interface BrowserTab {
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
  onGeminiVerificationRequired?: () => void;
  extensionsReady?: Promise<void>;
}

export interface DisposalGuard {
  projectId: string;
  invalidated: boolean;
}

export interface BrowserControllerState {
  readonly visibleTabs: Set<BrowserTab>;
  publishedLayout: DesktopBrowserLayout | undefined;
  generation: number;
  readonly activeDisposalGuards: Map<symbol, DisposalGuard>;
  readonly selected: Map<string, string>;
  readonly agentTarget: Map<string, string>;
  // Keyed by tabId so taking manual control of one tab never blocks sibling tabs in the same project.
  readonly human: Set<string>;
  readonly transferring: Set<string>;
  readonly tabs: Map<string, BrowserTab>;
  readonly contentsOwners: WeakMap<WebContents, BrowserTab>;
}

export interface BrowserControllerOps {
  readonly host: BrowserHost;
  readonly runtime: BrowserControllerRuntime;
  readonly store: BrowserControllerState;
  readonly downloads: BrowserDownloadsAdapter;
  createPluginDisabledError(): Error;
  isProjectDisabled(projectId: string): boolean;
  projectTabs(projectId: string): BrowserTab[];
  current(projectId: string): BrowserTab | undefined;
  hostWindow(): BrowserWindow;
  ownsTab(tab: BrowserTab): boolean;
  tabContents(tab: BrowserTab): WebContents;
  siteUrl(value: string): string;
  state(projectId: string, tab?: BrowserTab): void;
  getTab(projectId: string, target?: 'visible' | 'agent', loadDefaultUrl?: boolean): BrowserTab;
  resolveControlTab(projectId: string, tabId?: string): BrowserTab;
  loadTab(tab: BrowserTab, url: string, options?: Electron.LoadURLOptions): Promise<void>;
  createTab(projectId: string, options?: { loadDefaultUrl?: boolean }): BrowserTab;
  show(layout: DesktopBrowserLayout): void;
  removeTab(tab: BrowserTab, error?: Error): void;
  replaceTab(tab: BrowserTab, error?: Error): void;
  repaint(projectId: string): void;
  takeControl(projectId: string, tabId?: string): Promise<BrowserTab>;
}
