/**
 * @file 前端全局环境与宿主桥接类型声明。
 * @implementation 集中定义挂载在 window 上的桌面、Typed RPC、快捷键、界面偏好与通知宿主桥接对象。
 * @updated 2026-12-03T22:24:00-06:00
 */
import type { DesktopBrowserBridge } from '@shared/desktop/browser';
import type {
  DesktopBrowserExtensionRequest,
  DesktopBrowserExtensionState,
} from '@shared/desktop/browser-extension';
import type { DesktopFilesBridge } from '@shared/desktop/files';
import type { DesktopUiLanguageBridge } from '@shared/desktop/ui-language';
import type { DesktopUiNotificationsBridge } from '@shared/desktop/ui-notifications';
import type { DesktopUiThemeBridge } from '@shared/desktop/ui-theme';
import type { DesktopGitBridge } from '@shared/desktop/git';
import type { DesktopShortcutsBridge } from '@shared/desktop/shortcuts';
import type { DesktopChannelsBridge } from '@shared/channels/channels';
import type { DesktopClipboardBridge } from '@shared/desktop/clipboard';
import type { DesktopRpcBridge } from '@shared/desktop-rpc/types';

declare global {
  interface Window {
    atelierRpc?: DesktopRpcBridge;
    atelierDesktop?: DesktopBrowserBridge;
    atelierBrowserExtensions?: {
      vimium(request: DesktopBrowserExtensionRequest): Promise<DesktopBrowserExtensionState>;
    };
    atelierDesktopFiles?: DesktopFilesBridge;
    atelierUiLanguage?: DesktopUiLanguageBridge;
    atelierUiTheme?: DesktopUiThemeBridge;
    atelierUiNotifications?: DesktopUiNotificationsBridge;
    atelierGit?: DesktopGitBridge;
    atelierShortcuts?: DesktopShortcutsBridge;
    atelierChannels?: DesktopChannelsBridge;
    atelierClipboard?: DesktopClipboardBridge;
  }
}

export {};
