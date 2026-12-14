/**
 * @file 封装桌面原生浏览器状态推送的前端传输适配器。
 * @implementation 优先通过 Typed RPC 订阅 browser.state 事件，未注入时回退旧 window.atelierDesktop.subscribe，纯 Web 模式返回空退订函数。
 * @updated 2026-12-14T00:01:00-08:00
 */
import type { DesktopBrowserState } from '@shared/desktop/browser';
import { isDesktopRpcEventsAvailable, subscribeDesktopRpcEvent } from './client';

export function subscribeDesktopBrowserState(
  callback: (state: DesktopBrowserState) => void,
): () => void {
  if (isDesktopRpcEventsAvailable()) {
    return subscribeDesktopRpcEvent('browser.state', callback);
  }
  const legacy = typeof window !== 'undefined' ? window.atelierDesktop : undefined;
  return legacy?.subscribe(callback) ?? (() => undefined);
}
