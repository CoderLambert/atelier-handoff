/**
 * @file 封装桌面界面语言偏好域的前端传输适配器。
 * @implementation 优先通过 Typed RPC 读写桌面语言偏好，未注入时兼容旧 window.atelierUiLanguage，纯 Web 模式返回 undefined。
 * @updated 2026-12-03T22:24:00-06:00
 */
import type { DesktopUiLanguageBridge } from '@shared/desktop/ui-language';
import type { UiLocale } from '@shared/i18n/locale';
import { isDesktopRpcAvailable, tryCallDesktopRpc } from './client';

function legacyBridge(): DesktopUiLanguageBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierUiLanguage : undefined;
}

export function isDesktopUiLanguageAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge());
}

export const desktopUiLanguageClient = {
  async get(): Promise<UiLocale | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiLanguage.get');
    }
    return legacyBridge()?.get();
  },

  async set(locale: UiLocale): Promise<UiLocale | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiLanguage.set', locale);
    }
    return legacyBridge()?.set(locale);
  },
};
