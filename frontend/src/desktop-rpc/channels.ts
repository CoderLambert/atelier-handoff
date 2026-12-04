/**
 * @file 封装外部消息通道域的前端传输适配器。
 * @implementation 8 条请求-响应操作优先走 Typed RPC，2 条主进程事件推送优先走类型化事件订阅并兼容旧 window.atelierChannels。
 * @updated 2026-12-03T22:39:00-06:00
 */
import type { DesktopChannelsBridge } from '@shared/channels/channels';
import {
  callDesktopRpc,
  isDesktopRpcAvailable,
  isDesktopRpcEventsAvailable,
  subscribeDesktopRpcEvent,
} from './client';

function legacyBridge(): DesktopChannelsBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierChannels : undefined;
}

const rpcChannelsBridge: DesktopChannelsBridge = {
  getState: (channel) => callDesktopRpc('channels.getState', channel),
  saveConfig: (input) => callDesktopRpc('channels.saveConfig', input),
  testConnection: (input) => callDesktopRpc('channels.testConnection', input),
  toggle: (input) => callDesktopRpc('channels.toggle', input),
  approvePairing: (input) => callDesktopRpc('channels.approvePairing', input),
  rejectPairing: (input) => callDesktopRpc('channels.rejectPairing', input),
  unbind: (input) => callDesktopRpc('channels.unbind', input),
  setSession: (input) => callDesktopRpc('channels.setSession', input),
  onStatusChanged: (callback) =>
    isDesktopRpcEventsAvailable()
      ? subscribeDesktopRpcEvent('channels.statusChanged', callback)
      : (legacyBridge()?.onStatusChanged(callback) ?? (() => undefined)),
  onPairingRequested: (callback) =>
    isDesktopRpcEventsAvailable()
      ? subscribeDesktopRpcEvent('channels.pairingRequested', callback)
      : (legacyBridge()?.onPairingRequested(callback) ?? (() => undefined)),
};

export function isDesktopChannelsAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge());
}

export function resolveDesktopChannelsBridge(): DesktopChannelsBridge | undefined {
  if (isDesktopRpcAvailable()) return rpcChannelsBridge;
  return legacyBridge();
}
