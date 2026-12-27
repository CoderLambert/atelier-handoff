/**
 * @file 绑定外部消息通道的受信任 Electron RPC 处理器与状态/配对推送。
 * @implementation 8 条请求-响应通道复用主进程注入的声明式 Typed RPC 绑定器，2 条主进程事件推送保持独立订阅转发。
 * @updated 2026-12-03T22:31:00-06:00
 */
import type { BrowserWindow } from 'electron';
import {
  channelStatusSchema,
  desktopChannelsIpc,
  pendingPairingSchema,
} from '#shared/channels/channels.js';
import { channelsRpcContract } from '#shared/desktop-rpc/domains/channels.js';
import type { TrustedRpcBinder } from '../rpc-types.mjs';
import type { ChannelManager } from './channel-manager.mjs';

export interface ChannelsIpcHost<Connection extends { origin: string } = { origin: string }> {
  getWindow(): BrowserWindow | undefined;
  isStopping(): boolean;
  bindRpc: TrustedRpcBinder<Connection>;
}

export function bindChannelsIpc<Connection extends { origin: string }>(
  manager: ChannelManager,
  host: ChannelsIpcHost<Connection>,
): () => void {
  const sendToRenderer = (channel: string, payload: unknown) => {
    const win = host.getWindow();
    if (!win || win.isDestroyed() || win.webContents.isDestroyed() || host.isStopping()) return;
    win.webContents.send(channel, payload);
  };

  const unbindStatus = manager.onStatusChange((status) => {
    sendToRenderer(desktopChannelsIpc.statusChanged, channelStatusSchema.parse(status));
  });

  const unbindPairing = manager.onPairingRequested((pairing) => {
    sendToRenderer(desktopChannelsIpc.pairingRequested, pendingPairingSchema.parse(pairing));
  });

  const { unbind: unbindRpc } = host.bindRpc({
    contract: channelsRpcContract,
    handlers: {
      'channels.getState': (channel) => manager.getStateSnapshot(channel),
      'channels.saveConfig': (input) => manager.saveConfig(input),
      'channels.testConnection': (input) => manager.testConnection(input.channel, input.token),
      'channels.toggle': (input) => manager.toggleChannel(input.channel, input.enabled),
      'channels.approvePairing': (input) => manager.approvePairing(input.channel, input.chatId),
      'channels.rejectPairing': (input) => manager.rejectPairing(input.channel, input.chatId),
      'channels.unbind': (input) => manager.unbindAccount(input.channel, input.chatId),
      'channels.setSession': (input) => manager.setSession(input),
    },
  });

  return () => {
    unbindStatus();
    unbindPairing();
    unbindRpc();
  };
}
