/**
 * @file 管理工作台窗口、配对请求和原生恢复入口。
 * @implementation 使用统一可信 Origin 校验限制可信页导航、重定向与 HTTP 配对范围，按开发启动选用持久分区，并提供原生恢复对话框。
 * @updated 2026-12-25T23:57:00-06:00
 */
import { BrowserWindow, dialog, shell } from 'electron';
import { desktopHostDeadlines, desktopPairingHeader } from '#shared/desktop/host.js';
import { desktopT, DesktopHostError, diagnosticText } from '../i18n.mjs';
import { uiThemeBackgroundColors, type UiTheme } from '#shared/desktop/ui-theme.js';
import { tryParseUrl } from '#shared/security/url-guard.js';
import {
  isAllowedExternalOpenUrl,
  isTrustedOriginUrl,
  isWorkbenchPermissionAllowed,
  isWorkbenchPermissionRequestAllowed,
} from './window-permissions.mjs';

export function createWindow(
  preload: string,
  getOrigin: () => string | undefined,
  theme: UiTheme,
  preserveStorage = false,
): BrowserWindow {
  const hideMenuBar = process.platform === 'linux' || process.platform === 'win32';
  const owner = new BrowserWindow({
    width: 1440,
    height: 960,
    show: false,
    title: 'atelier',
    backgroundColor: uiThemeBackgroundColors[theme],
    ...(hideMenuBar ? { autoHideMenuBar: true } : {}),
    webPreferences: {
      preload,
      partition: preserveStorage ? 'persist:atelier-development' : 'atelier-workbench',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  if (hideMenuBar) owner.setMenuBarVisibility(false);
  const wc = owner.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalOpenUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  wc.on('will-attach-webview', (event) => event.preventDefault());
  wc.on('will-navigate', (event, url) => {
    if (!isTrustedOriginUrl(url, getOrigin())) event.preventDefault();
  });
  wc.on('will-redirect', (event, url) => {
    if (!isTrustedOriginUrl(url, getOrigin())) event.preventDefault();
  });
  wc.session.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const trustedOrigin = getOrigin();
    if (!trustedOrigin) return false;
    const isTrusted =
      requestingOrigin === trustedOrigin ||
      (webContents !== null &&
        !webContents.isDestroyed() &&
        webContents.mainFrame.origin === trustedOrigin);
    return isWorkbenchPermissionAllowed(permission, isTrusted);
  });
  wc.session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const trustedOrigin = getOrigin();
    if (!trustedOrigin) {
      callback(false);
      return;
    }
    const isTrusted =
      isTrustedOriginUrl(details.requestingUrl, trustedOrigin) ||
      (!webContents.isDestroyed() && webContents.mainFrame.origin === trustedOrigin);
    const mediaTypes =
      'mediaTypes' in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : undefined;
    callback(isWorkbenchPermissionRequestAllowed(permission, isTrusted, mediaTypes));
  });
  return owner;
}

export function bindPairing(owner: BrowserWindow, origin: string, pairing: string): () => void {
  const wc = owner.webContents;
  const request = wc.session.webRequest;
  request.onBeforeSendHeaders({ urls: ['http://127.0.0.1/*'] }, (details, callback) => {
    const url = tryParseUrl(details.url);
    if (
      !url ||
      url.origin !== origin ||
      !url.pathname.startsWith('/api/') ||
      wc.isDestroyed() ||
      details.webContentsId !== wc.id ||
      wc.mainFrame.origin !== origin ||
      (details.initiatorOrigin !== undefined && details.initiatorOrigin !== origin) ||
      (details.frame !== wc.mainFrame &&
        !(
          details.resourceType === 'subFrame' &&
          details.initiatorOrigin === origin &&
          details.method === 'GET' &&
          /^\/api\/artifacts\/[a-f0-9-]{36}\/preview$/.test(url.pathname)
        ))
    ) {
      callback({});
      return;
    }
    callback({ requestHeaders: { ...details.requestHeaders, [desktopPairingHeader]: pairing } });
  });
  return () => request.onBeforeSendHeaders(null);
}

export async function loadWindow(owner: BrowserWindow, origin: string): Promise<void> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      owner.loadURL(origin),
      new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(() => {
          reject(new DesktopHostError('host.failure.windowTimeout'));
        }, desktopHostDeadlines.window);
      }),
    ]);
  } finally {
    clearTimeout(deadline);
  }
}

export function focusWindow(owner: BrowserWindow): void {
  if (owner.isDestroyed()) return;
  if (owner.isMinimized()) owner.restore();
  owner.show();
  owner.focus();
}

export async function retryRuntime(
  reason: DesktopHostError,
  signal: AbortSignal,
): Promise<boolean> {
  const diagnostic = diagnosticText(reason.cause);
  const detail = desktopT('host.recovery.detail');
  const result = await dialog.showMessageBox({
    type: 'warning',
    title: 'atelier',
    message: desktopT(reason.key),
    detail: diagnostic
      ? `${detail}\n\n${desktopT('host.recovery.diagnostic', { diagnostic })}`
      : detail,
    buttons: [desktopT('host.recovery.restart'), desktopT('host.action.exit')],
    defaultId: 0,
    cancelId: 1,
    signal,
  });
  return result.response === 0 && !signal.aborted;
}
